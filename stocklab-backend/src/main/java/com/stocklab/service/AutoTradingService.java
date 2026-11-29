package com.stocklab.service;

import com.stocklab.domain.model.MlPrediction;
import com.stocklab.domain.model.PaperTrade;
import com.stocklab.domain.model.RiskLog;
import com.stocklab.domain.model.Stock;
import com.stocklab.infrastructure.repository.MlPredictionRepository;
import com.stocklab.infrastructure.repository.PaperTradeRepository;
import com.stocklab.infrastructure.repository.RiskLogRepository;
import com.stocklab.infrastructure.repository.StockRepository;
import com.stocklab.presentation.dto.OrderRequest;
import com.stocklab.presentation.dto.SignalResponse;
import com.stocklab.service.RiskEngine.RiskCheckRequest;
import com.stocklab.service.RiskEngine.RiskDecision;
import jakarta.annotation.PostConstruct;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.stream.Collectors;

/**
 * [P4-03 / P4-05 / P4-07] AutoTradingService — Hệ thống AI Paper Trading Bot có Risk Engine kiểm soát:
 * - Quỹ vốn ảo khởi tạo: 100,000,000 VND.
 * - Cron job mỗi 5 phút: Pull tín hiệu từ MLService -> Đánh giá qua 6 rules của RiskEngine -> Đặt lệnh Paper Trade.
 * - Đồng thời có thể đồng bộ lệnh sang OrderService (OMS) qua tài khoản bot_01 để khớp lệnh thực tế trên sổ lệnh mô phỏng.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AutoTradingService {

    public static final BigDecimal INITIAL_VIRTUAL_CAPITAL = BigDecimal.valueOf(100_000_000); // 100 triệu VND
    private static final double MIN_BUY_CONFIDENCE = 0.52;

    private final MLService mlService;
    private final RiskEngine riskEngine;
    private final PaperTradeRepository paperTradeRepository;
    private final RiskLogRepository riskLogRepository;
    private final MlPredictionRepository mlPredictionRepository;
    private final StockRepository stockRepository;
    private final OrderService orderService;

    private final AtomicBoolean autoBotEnabled = new AtomicBoolean(true);
    private volatile BigDecimal peakNav = INITIAL_VIRTUAL_CAPITAL;
    private volatile LocalDateTime lastCycleTime = null;
    private final List<EquityPoint> equityCurve = new CopyOnWriteArrayList<>();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class EquityPoint {
        private String time;
        private BigDecimal nav;
        private BigDecimal cash;
        private BigDecimal positionsValue;
        private Double drawdownPercent;
    }

    @PostConstruct
    public void init() {
        recordEquityPoint();
    }

    /**
     * [P4-07] Cron job tự động chạy mỗi 5 phút (300,000 ms).
     * Khởi chạy lần đầu sau 25 giây khi server start để có sẵn dữ liệu trên Dashboard.
     */
    @Scheduled(initialDelay = 25000, fixedRate = 300000)
    public void scheduledAutoTradingCycle() {
        if (!autoBotEnabled.get()) {
            return;
        }
        try {
            runTradingCycle(false);
        } catch (Exception e) {
            log.warn("[AutoTradingService] Scheduled cycle encountered error: {}", e.getMessage());
        }
    }

    /**
     * Thực thi 1 chu kỳ quét tín hiệu AI -> Kiểm tra Risk Engine -> Khớp lệnh Paper Trading.
     */
    @Transactional
    public Map<String, Object> runTradingCycle(boolean manualTrigger) {
        lastCycleTime = LocalDateTime.now();
        List<SignalResponse> signals = mlService.getAllSignals();
        Map<String, Stock> stockMap = stockRepository.findAll().stream()
                .collect(Collectors.toMap(s -> s.getTicker().toUpperCase(), s -> s, (a, b) -> a));

        int evaluated = 0;
        int executedBuys = 0;
        int executedSells = 0;
        int rejected = 0;

        // 1. Kiểm tra các vị thế đang mở (OPEN) trước để xử lý Stop-Loss (-5%), Take-Profit (+10%) hoặc tín hiệu SELL
        List<PaperTrade> openPositions = paperTradeRepository.findByStatusOrderByOpenedAtDesc("OPEN");
        Map<String, SignalResponse> signalMap = signals.stream()
                .collect(Collectors.toMap(s -> s.getSymbol().toUpperCase(), s -> s, (a, b) -> a));

        for (PaperTrade pos : openPositions) {
            String sym = pos.getSymbol().toUpperCase();
            Stock stock = stockMap.get(sym);
            BigDecimal currentPrice = (stock != null && stock.getCurrentPrice() != null && stock.getCurrentPrice().compareTo(BigDecimal.ZERO) > 0)
                    ? stock.getCurrentPrice()
                    : pos.getEntryPrice();

            double unrealizedRatio = 0.0;
            if (pos.getEntryPrice() != null && pos.getEntryPrice().compareTo(BigDecimal.ZERO) > 0) {
                unrealizedRatio = currentPrice.subtract(pos.getEntryPrice())
                        .divide(pos.getEntryPrice(), 6, RoundingMode.HALF_UP)
                        .doubleValue();
            }

            SignalResponse sig = signalMap.get(sym);
            String sigType = sig != null ? sig.getSignal() : "HOLD";

            // Đánh giá qua RiskEngine nếu là SELL hoặc vi phạm ngưỡng Stop-Loss / Take-Profit
            if ("SELL".equalsIgnoreCase(sigType)
                    || unrealizedRatio <= RiskEngine.STOP_LOSS_THRESHOLD
                    || unrealizedRatio >= RiskEngine.TAKE_PROFIT_THRESHOLD) {
                evaluated++;
                PortfolioSnapshot snap = computePortfolioSnapshot(stockMap);
                RiskCheckRequest checkReq = RiskCheckRequest.builder()
                        .stockId(pos.getStockId())
                        .symbol(sym)
                        .signalType(sigType)
                        .portfolioTotalValue(snap.nav)
                        .peakPortfolioValue(peakNav)
                        .cashAvailable(snap.cashAvailable)
                        .unrealizedPnlRatio(unrealizedRatio)
                        .build();

                RiskDecision decision = riskEngine.evaluate(checkReq);
                if (decision.isAccepted() && "SELL".equalsIgnoreCase(decision.getAction())) {
                    closePosition(pos, currentPrice);
                    forwardToOrderService(sym, "SELL", pos.getQuantity(), currentPrice);
                    executedSells++;
                } else {
                    rejected++;
                }
            }
        }

        // 2. Xét các tín hiệu MUA (BUY) có độ tin cậy cao nhất
        List<SignalResponse> buyCandidates = signals.stream()
                .filter(s -> "BUY".equalsIgnoreCase(s.getSignal()))
                .filter(s -> (s.getConfidence() != null ? s.getConfidence() : 0.0) >= MIN_BUY_CONFIDENCE)
                .sorted(Comparator.comparing((SignalResponse s) -> s.getConfidence() != null ? s.getConfidence() : 0.0).reversed())
                .limit(5)
                .collect(Collectors.toList());

        for (SignalResponse candidate : buyCandidates) {
            evaluated++;
            String sym = candidate.getSymbol().toUpperCase();
            Stock stock = stockMap.get(sym);
            if (stock == null || stock.getCurrentPrice() == null || stock.getCurrentPrice().compareTo(BigDecimal.ZERO) <= 0) {
                continue;
            }

            // Lưu lịch sử dự báo vào bảng ml_predictions phục vụ Feedback Loop 5 ngày
            savePredictionRecord(stock, candidate);

            PortfolioSnapshot snap = computePortfolioSnapshot(stockMap);
            BigDecimal currentPosVal = snap.positionValuesBySymbol.getOrDefault(sym, BigDecimal.ZERO);

            // Tính toán quy mô lệnh đặt mục tiêu: ~8% tổng NAV (nằm trong ngưỡng 10% Max Position & 20% Cash)
            BigDecimal targetOrderBudget = snap.nav.multiply(BigDecimal.valueOf(0.08));
            BigDecimal maxByCash = snap.cashAvailable.multiply(BigDecimal.valueOf(0.18));
            BigDecimal budget = targetOrderBudget.min(maxByCash);

            int rawQty = budget.divide(stock.getCurrentPrice(), 0, RoundingMode.DOWN).intValue();
            int qty = Math.max(10, (rawQty / 10) * 10); // Làm tròn lô 10 CP
            BigDecimal orderValue = stock.getCurrentPrice().multiply(BigDecimal.valueOf(qty));

            RiskCheckRequest checkReq = RiskCheckRequest.builder()
                    .stockId(stock.getId())
                    .symbol(sym)
                    .signalType("BUY")
                    .orderValue(orderValue)
                    .currentPositionValue(currentPosVal)
                    .portfolioTotalValue(snap.nav)
                    .cashAvailable(snap.cashAvailable)
                    .peakPortfolioValue(peakNav)
                    .build();

            RiskDecision decision = riskEngine.evaluate(checkReq);
            if (decision.isAccepted() && "BUY".equalsIgnoreCase(decision.getAction())) {
                PaperTrade trade = PaperTrade.builder()
                        .stockId(stock.getId())
                        .symbol(sym)
                        .side("BUY")
                        .quantity(qty)
                        .entryPrice(stock.getCurrentPrice())
                        .signalConfidence(candidate.getConfidence())
                        .modelVersion(candidate.getModelVersion() != null ? candidate.getModelVersion() : "v1")
                        .status("OPEN")
                        .build();
                paperTradeRepository.save(trade);
                forwardToOrderService(sym, "BUY", qty, stock.getCurrentPrice());
                executedBuys++;
            } else {
                rejected++;
            }
        }

        // 3. Nếu người dùng bấm "Chạy chu kỳ ngay" mà mọi mã BUY đều đang dính Cooldown,
        // thử đánh giá thêm 1 mã HOLD/SELL để minh họa rõ quyết định của Risk Engine trong bảng log
        if (manualTrigger && evaluated == 0 && !signals.isEmpty()) {
            SignalResponse sample = signals.get(0);
            PortfolioSnapshot snap = computePortfolioSnapshot(stockMap);
            riskEngine.evaluate(RiskCheckRequest.builder()
                    .stockId(sample.getStockId())
                    .symbol(sample.getSymbol())
                    .signalType(sample.getSignal())
                    .portfolioTotalValue(snap.nav)
                    .peakPortfolioValue(peakNav)
                    .cashAvailable(snap.cashAvailable)
                    .orderValue(BigDecimal.ZERO)
                    .build());
            evaluated++;
            rejected++;
        }

        recordEquityPoint();

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("evaluatedSignals", evaluated);
        summary.put("executedBuys", executedBuys);
        summary.put("executedSells", executedSells);
        summary.put("rejectedByRiskEngine", rejected);
        summary.put("timestamp", lastCycleTime.toString());
        return summary;
    }

    /**
     * Đóng một vị thế Paper Trade đang mở (chốt lời / cắt lỗ thủ công hoặc tự động).
     */
    @Transactional
    public PaperTrade closePositionById(Long tradeId) {
        PaperTrade trade = paperTradeRepository.findById(tradeId)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy lệnh Paper Trade #" + tradeId));
        if (!"OPEN".equalsIgnoreCase(trade.getStatus())) {
            return trade;
        }
        Stock stock = stockRepository.findByTicker(trade.getSymbol()).orElse(null);
        BigDecimal exitPrice = (stock != null && stock.getCurrentPrice() != null)
                ? stock.getCurrentPrice()
                : trade.getEntryPrice();
        PaperTrade closed = closePosition(trade, exitPrice);
        recordEquityPoint();
        return closed;
    }

    /**
     * Lấy toàn bộ dữ liệu tổng hợp cho trang Risk Engine & Paper Trading Dashboard.
     */
    public Map<String, Object> getDashboardState() {
        Map<String, Stock> stockMap = stockRepository.findAll().stream()
                .collect(Collectors.toMap(s -> s.getTicker().toUpperCase(), s -> s, (a, b) -> a));

        PortfolioSnapshot snap = computePortfolioSnapshot(stockMap);
        double drawdownPct = riskEngine.calculateDrawdown(snap.nav, peakNav) * 100.0;

        List<PaperTrade> allTrades = paperTradeRepository.findTop100ByOrderByOpenedAtDesc();
        List<Map<String, Object>> enrichedTrades = new ArrayList<>();
        int winCount = 0;
        int closedCount = 0;

        for (PaperTrade t : allTrades) {
            Stock st = stockMap.get(t.getSymbol().toUpperCase());
            BigDecimal livePrice = (st != null && st.getCurrentPrice() != null) ? st.getCurrentPrice() : t.getEntryPrice();
            BigDecimal currentPnl = t.getPnl();
            Double currentPnlPct = t.getPnlPercent();

            if ("OPEN".equalsIgnoreCase(t.getStatus()) && t.getEntryPrice() != null && t.getEntryPrice().compareTo(BigDecimal.ZERO) > 0) {
                currentPnl = livePrice.subtract(t.getEntryPrice()).multiply(BigDecimal.valueOf(t.getQuantity()));
                currentPnlPct = livePrice.subtract(t.getEntryPrice())
                        .divide(t.getEntryPrice(), 4, RoundingMode.HALF_UP)
                        .doubleValue() * 100.0;
            } else if ("CLOSED".equalsIgnoreCase(t.getStatus())) {
                closedCount++;
                if (t.getPnl() != null && t.getPnl().compareTo(BigDecimal.ZERO) > 0) {
                    winCount++;
                }
            }

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", t.getId());
            row.put("symbol", t.getSymbol());
            row.put("side", t.getSide());
            row.put("quantity", t.getQuantity());
            row.put("entryPrice", t.getEntryPrice());
            row.put("currentPrice", "OPEN".equalsIgnoreCase(t.getStatus()) ? livePrice : t.getExitPrice());
            row.put("exitPrice", t.getExitPrice());
            row.put("pnl", currentPnl);
            row.put("pnlPercent", currentPnlPct);
            row.put("signalConfidence", t.getSignalConfidence());
            row.put("modelVersion", t.getModelVersion());
            row.put("status", t.getStatus());
            row.put("openedAt", t.getOpenedAt());
            row.put("closedAt", t.getClosedAt());
            row.put("cooldownSeconds", riskEngine.getRemainingCooldownSeconds(t.getSymbol()));
            enrichedTrades.add(row);
        }

        // Danh sách các mã đang trong Cooldown 10 phút
        List<Map<String, Object>> activeCooldowns = new ArrayList<>();
        for (String sym : stockMap.keySet()) {
            long rem = riskEngine.getRemainingCooldownSeconds(sym);
            if (rem > 0) {
                activeCooldowns.add(Map.of("symbol", sym, "remainingSeconds", rem));
            }
        }

        List<RiskLog> recentRiskLogs = riskLogRepository.findTop50ByOrderByCreatedAtDesc();
        long acceptedCount = riskLogRepository.countByDecision("ACCEPT");
        long rejectedCount = riskLogRepository.countByDecision("REJECT");

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("botEnabled", autoBotEnabled.get());
        data.put("lastCycleTime", lastCycleTime);
        data.put("initialCapital", INITIAL_VIRTUAL_CAPITAL);
        data.put("nav", snap.nav);
        data.put("peakNav", peakNav);
        data.put("cashAvailable", snap.cashAvailable);
        data.put("openPositionsValue", snap.openPositionsMarketValue);
        data.put("realizedPnl", snap.realizedPnl);
        data.put("unrealizedPnl", snap.unrealizedPnl);
        data.put("totalPnl", snap.nav.subtract(INITIAL_VIRTUAL_CAPITAL));
        data.put("totalReturnPercent", snap.nav.subtract(INITIAL_VIRTUAL_CAPITAL)
                .divide(INITIAL_VIRTUAL_CAPITAL, 4, RoundingMode.HALF_UP).doubleValue() * 100.0);
        data.put("drawdownPercent", Math.round(drawdownPct * 100.0) / 100.0);
        data.put("winRate", closedCount > 0 ? Math.round((winCount * 1000.0) / closedCount) / 10.0 : 0.0);
        data.put("openPositionsCount", snap.openPositionsCount);
        data.put("closedTradesCount", closedCount);
        data.put("riskRules", Map.of(
                "maxPositionSizePercent", RiskEngine.MAX_POSITION_SIZE_RATIO * 100,
                "maxOrderValuePercent", RiskEngine.MAX_ORDER_VALUE_RATIO * 100,
                "stopLossPercent", RiskEngine.STOP_LOSS_THRESHOLD * 100,
                "takeProfitPercent", RiskEngine.TAKE_PROFIT_THRESHOLD * 100,
                "maxDrawdownPercent", RiskEngine.MAX_DRAWDOWN_LIMIT * 100,
                "cooldownMinutes", RiskEngine.COOLDOWN_MINUTES
        ));
        data.put("activeCooldowns", activeCooldowns);
        data.put("riskStats", Map.of("accepted", acceptedCount, "rejected", rejectedCount));
        data.put("riskLogs", recentRiskLogs);
        data.put("trades", enrichedTrades);
        data.put("equityCurve", equityCurve);
        return data;
    }

    public boolean toggleAutoBot() {
        boolean next = !autoBotEnabled.get();
        autoBotEnabled.set(next);
        return next;
    }

    // ===== Helpers =====

    private PaperTrade closePosition(PaperTrade pos, BigDecimal exitPrice) {
        pos.setExitPrice(exitPrice);
        pos.setStatus("CLOSED");
        pos.setClosedAt(LocalDateTime.now());

        BigDecimal diff = exitPrice.subtract(pos.getEntryPrice());
        BigDecimal pnl = diff.multiply(BigDecimal.valueOf(pos.getQuantity()));
        double pnlPct = pos.getEntryPrice().compareTo(BigDecimal.ZERO) > 0
                ? diff.divide(pos.getEntryPrice(), 4, RoundingMode.HALF_UP).doubleValue() * 100.0
                : 0.0;

        pos.setPnl(pnl);
        pos.setPnlPercent(pnlPct);
        return paperTradeRepository.save(pos);
    }

    /**
     * [P4-03] Integrate: Signal -> Risk Engine -> nếu pass -> OrderService (OMS)
     */
    private void forwardToOrderService(String ticker, String side, int quantity, BigDecimal price) {
        try {
            OrderRequest req = new OrderRequest();
            req.setTicker(ticker);
            req.setSide(side);
            req.setOrderType("LIMIT");
            req.setQuantity(quantity);
            req.setPrice(price);
            orderService.placeOrder("bot_01", req);
        } catch (Exception e) {
            log.trace("[AutoTradingService] OrderService forward skipped: {}", e.getMessage());
        }
    }

    private void savePredictionRecord(Stock stock, SignalResponse sig) {
        try {
            MlPrediction pred = MlPrediction.builder()
                    .stockId(stock.getId())
                    .symbol(stock.getTicker())
                    .signalType(sig.getSignal())
                    .confidence(sig.getConfidence() != null ? sig.getConfidence() : 0.5)
                    .entryPrice(stock.getCurrentPrice())
                    .modelVersion(sig.getModelVersion() != null ? sig.getModelVersion() : "v1")
                    .build();
            mlPredictionRepository.save(pred);
        } catch (Exception e) {
            log.trace("[AutoTradingService] Could not save ml_prediction: {}", e.getMessage());
        }
    }

    private void recordEquityPoint() {
        try {
            Map<String, Stock> stockMap = stockRepository.findAll().stream()
                    .collect(Collectors.toMap(s -> s.getTicker().toUpperCase(), s -> s, (a, b) -> a));
            PortfolioSnapshot snap = computePortfolioSnapshot(stockMap);
            double dd = riskEngine.calculateDrawdown(snap.nav, peakNav) * 100.0;
            String label = LocalDateTime.now().format(DateTimeFormatter.ofPattern("HH:mm:ss"));

            equityCurve.add(EquityPoint.builder()
                    .time(label)
                    .nav(snap.nav)
                    .cash(snap.cashAvailable)
                    .positionsValue(snap.openPositionsMarketValue)
                    .drawdownPercent(Math.round(dd * 100.0) / 100.0)
                    .build());

            if (equityCurve.size() > 30) {
                equityCurve.remove(0);
            }
        } catch (Exception ignored) {}
    }

    private static class PortfolioSnapshot {
        BigDecimal cashAvailable;
        BigDecimal openPositionsCost;
        BigDecimal openPositionsMarketValue;
        BigDecimal realizedPnl;
        BigDecimal unrealizedPnl;
        BigDecimal nav;
        int openPositionsCount;
        Map<String, BigDecimal> positionValuesBySymbol = new HashMap<>();
    }

    private PortfolioSnapshot computePortfolioSnapshot(Map<String, Stock> stockMap) {
        PortfolioSnapshot s = new PortfolioSnapshot();
        List<PaperTrade> all = paperTradeRepository.findAll();

        BigDecimal openCost = BigDecimal.ZERO;
        BigDecimal openMarket = BigDecimal.ZERO;
        BigDecimal realized = BigDecimal.ZERO;
        int openCount = 0;

        for (PaperTrade t : all) {
            if ("OPEN".equalsIgnoreCase(t.getStatus())) {
                openCount++;
                BigDecimal cost = t.getEntryPrice().multiply(BigDecimal.valueOf(t.getQuantity()));
                openCost = openCost.add(cost);

                Stock st = stockMap.get(t.getSymbol().toUpperCase());
                BigDecimal curPrice = (st != null && st.getCurrentPrice() != null) ? st.getCurrentPrice() : t.getEntryPrice();
                BigDecimal mktVal = curPrice.multiply(BigDecimal.valueOf(t.getQuantity()));
                openMarket = openMarket.add(mktVal);

                s.positionValuesBySymbol.merge(t.getSymbol().toUpperCase(), mktVal, BigDecimal::add);
            } else if ("CLOSED".equalsIgnoreCase(t.getStatus()) && t.getPnl() != null) {
                realized = realized.add(t.getPnl());
            }
        }

        s.openPositionsCount = openCount;
        s.openPositionsCost = openCost;
        s.openPositionsMarketValue = openMarket;
        s.realizedPnl = realized;
        s.unrealizedPnl = openMarket.subtract(openCost);
        s.cashAvailable = INITIAL_VIRTUAL_CAPITAL.add(realized).subtract(openCost).max(BigDecimal.ZERO);
        s.nav = s.cashAvailable.add(openMarket);

        if (s.nav.compareTo(peakNav) > 0) {
            peakNav = s.nav;
        }
        return s;
    }
}
