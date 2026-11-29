package com.stocklab.service;

import com.stocklab.domain.model.RiskLog;
import com.stocklab.infrastructure.repository.RiskLogRepository;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/**
 * [P4-01 / P4-02] RiskEngine — Bộ kiểm soát rủi ro 6 quy tắc chuẩn Enterprise cho Auto Trading:
 * 1. MAX_DRAWDOWN       : Dừng mọi lệnh MUA mới nếu tổng tài sản (NAV) sụt giảm > 20% so với đỉnh.
 * 2. TRADE_COOLDOWN     : Không giao dịch cùng 1 mã trong vòng 10 phút (lưu Redis + in-memory fallback).
 * 3. MAX_POSITION_SIZE  : Giá trị nắm giữ của 1 mã không vượt quá 10% tổng giá trị danh mục (NAV).
 * 4. MAX_ORDER_VALUE    : Giá trị 1 lệnh đặt không vượt quá 20% lượng tiền mặt khả dụng (Cash Available).
 * 5. STOP_LOSS          : Kích hoạt lệnh BÁN cắt lỗ khi vị thế đang mở có Unrealized P&L <= -5%.
 * 6. TAKE_PROFIT        : Kích hoạt lệnh BÁN chốt lời khi vị thế đang mở có Unrealized P&L >= +10%.
 */
@Service
@Slf4j
public class RiskEngine {

    public static final double MAX_POSITION_SIZE_RATIO = 0.10; // 10% tổng NAV
    public static final double MAX_ORDER_VALUE_RATIO = 0.20;   // 20% tiền mặt khả dụng
    public static final double STOP_LOSS_THRESHOLD = -0.05;    // -5% Unrealized P&L
    public static final double TAKE_PROFIT_THRESHOLD = 0.10;   // +10% Unrealized P&L
    public static final double MAX_DRAWDOWN_LIMIT = 0.20;      // 20% sụt giảm từ đỉnh NAV
    public static final long COOLDOWN_MINUTES = 10;            // 10 phút cooldown mỗi mã

    private static final String COOLDOWN_REDIS_PREFIX = "risk:cooldown:";

    private final RiskLogRepository riskLogRepository;
    private final StringRedisTemplate redisTemplate;

    // Fallback in-memory cooldown map phòng trường hợp Redis local không bật
    private final Map<String, Instant> localCooldownMap = new ConcurrentHashMap<>();

    public RiskEngine(RiskLogRepository riskLogRepository, StringRedisTemplate redisTemplate) {
        this.riskLogRepository = riskLogRepository;
        this.redisTemplate = redisTemplate;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RiskCheckRequest {
        private Long stockId;
        private String symbol;
        private String signalType; // BUY | SELL | HOLD
        private BigDecimal orderValue;
        private BigDecimal currentPositionValue;
        private BigDecimal portfolioTotalValue; // NAV hiện tại
        private BigDecimal cashAvailable;
        private BigDecimal peakPortfolioValue;  // Đỉnh NAV
        private Double unrealizedPnlRatio;      // Ví dụ: -0.06 (-6%) hoặc +0.12 (+12%)
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RiskDecision {
        private boolean accepted;
        private String ruleName;
        private String action; // BUY | SELL | BLOCK
        private String reason;
    }

    /**
     * Đánh giá một tín hiệu giao dịch hoặc vị thế qua 6 quy tắc quản trị rủi ro
     * và ghi nhận trực tiếp vào bảng risk_logs.
     */
    public RiskDecision evaluate(RiskCheckRequest req) {
        String sym = req.getSymbol() != null ? req.getSymbol().toUpperCase().trim() : "UNKNOWN";
        String sig = req.getSignalType() != null ? req.getSignalType().toUpperCase().trim() : "HOLD";

        // Rule 5 & 6: Kiểm tra Stop-Loss (-5%) và Take-Profit (+10%) trước tiên cho vị thế đang mở
        if (req.getUnrealizedPnlRatio() != null) {
            double pnl = req.getUnrealizedPnlRatio();
            if (pnl <= STOP_LOSS_THRESHOLD) {
                String reason = String.format(
                        "Kích hoạt Cắt lỗ tự động (Stop Loss): Lợi nhuận tạm tính %.2f%% chạm ngưỡng cắt lỗ %.0f%%",
                        pnl * 100, STOP_LOSS_THRESHOLD * 100);
                return recordDecision(req, "STOP_LOSS", true, "SELL", reason);
            }
            if (pnl >= TAKE_PROFIT_THRESHOLD) {
                String reason = String.format(
                        "Kích hoạt Chốt lời tự động (Take Profit): Lợi nhuận tạm tính +%.2f%% vượt mục tiêu +%.0f%%",
                        pnl * 100, TAKE_PROFIT_THRESHOLD * 100);
                return recordDecision(req, "TAKE_PROFIT", true, "SELL", reason);
            }
        }

        // Nếu tín hiệu là HOLD và không vi phạm Stop-Loss/Take-Profit -> Bỏ qua đặt lệnh
        if ("HOLD".equals(sig)) {
            return recordDecision(req, "HOLD_SIGNAL", false, "BLOCK",
                    "Tín hiệu AI ở trạng thái NẮM GIỮ (HOLD), không phát sinh giao dịch mới");
        }

        // Rule 1: Max Drawdown (> 20%) — khóa toàn bộ chiều MUA mới nếu danh mục sụt giảm quá 20%
        double drawdown = calculateDrawdown(req.getPortfolioTotalValue(), req.getPeakPortfolioValue());
        if (drawdown > MAX_DRAWDOWN_LIMIT && "BUY".equals(sig)) {
            String reason = String.format(
                    "Từ chối lệnh MUA: Mức sụt giảm danh mục (Drawdown) hiện tại %.2f%% vượt ngưỡng an toàn tối đa %.0f%%",
                    drawdown * 100, MAX_DRAWDOWN_LIMIT * 100);
            return recordDecision(req, "MAX_DRAWDOWN", false, "BLOCK", reason);
        }

        // Rule 2: Trade Cooldown (10 phút trên cùng 1 mã cổ phiếu)
        long remainingCooldownSec = getRemainingCooldownSeconds(sym);
        if (remainingCooldownSec > 0) {
            String reason = String.format(
                    "Từ chối lệnh %s: Mã %s đang trong thời gian chờ (Cooldown 10 phút), còn lại %d giây",
                    sig, sym, remainingCooldownSec);
            return recordDecision(req, "TRADE_COOLDOWN", false, "BLOCK", reason);
        }

        // Các quy tắc tỷ trọng vốn chỉ kiểm tra cho chiều MUA
        if ("BUY".equals(sig)) {
            BigDecimal nav = req.getPortfolioTotalValue() != null ? req.getPortfolioTotalValue() : BigDecimal.ZERO;
            BigDecimal cash = req.getCashAvailable() != null ? req.getCashAvailable() : BigDecimal.ZERO;
            BigDecimal currentPos = req.getCurrentPositionValue() != null ? req.getCurrentPositionValue() : BigDecimal.ZERO;
            BigDecimal orderVal = req.getOrderValue() != null ? req.getOrderValue() : BigDecimal.ZERO;

            // Rule 4: Max Order Value (1 lệnh không vượt quá 20% tiền mặt khả dụng)
            BigDecimal maxOrderAllowed = cash.multiply(BigDecimal.valueOf(MAX_ORDER_VALUE_RATIO));
            if (orderVal.compareTo(BigDecimal.ZERO) <= 0 || orderVal.compareTo(maxOrderAllowed) > 0) {
                String reason = String.format(
                        "Từ chối lệnh MUA: Giá trị lệnh (%s ₫) vượt quá 20%% số dư tiền mặt khả dụng (Tối đa %s ₫)",
                        formatVnd(orderVal), formatVnd(maxOrderAllowed));
                return recordDecision(req, "MAX_ORDER_VALUE", false, "BLOCK", reason);
            }

            // Rule 3: Max Position Size (Tổng giá trị vị thế của 1 mã không vượt quá 10% tổng NAV)
            BigDecimal maxPosAllowed = nav.multiply(BigDecimal.valueOf(MAX_POSITION_SIZE_RATIO));
            BigDecimal projectedPos = currentPos.add(orderVal);
            if (nav.compareTo(BigDecimal.ZERO) <= 0 || projectedPos.compareTo(maxPosAllowed) > 0) {
                String reason = String.format(
                        "Từ chối lệnh MUA: Tổng vị thế dự kiến của %s (%s ₫) vượt giới hạn 10%% tổng NAV (Tối đa %s ₫)",
                        sym, formatVnd(projectedPos), formatVnd(maxPosAllowed));
                return recordDecision(req, "MAX_POSITION_SIZE", false, "BLOCK", reason);
            }
        }

        // Đạt tất cả 6 quy tắc -> Cho phép đặt lệnh và kích hoạt Cooldown 10 phút
        markTradeCooldown(sym);
        String passReason = String.format(
                "Đạt toàn bộ 6 quy tắc kiểm soát rủi ro (Drawdown %.2f%% <= 20%%, tỷ trọng vị thế <= 10%% NAV, giá trị lệnh <= 20%% tiền mặt)",
                drawdown * 100);
        return recordDecision(req, "ALL_RULES_PASSED", true, sig, passReason);
    }

    /**
     * Tính toán tỷ lệ sụt giảm tài sản (Drawdown) từ đỉnh NAV.
     */
    public double calculateDrawdown(BigDecimal currentNav, BigDecimal peakNav) {
        if (currentNav == null || peakNav == null || peakNav.compareTo(BigDecimal.ZERO) <= 0) {
            return 0.0;
        }
        if (currentNav.compareTo(peakNav) >= 0) {
            return 0.0;
        }
        BigDecimal drop = peakNav.subtract(currentNav);
        return drop.divide(peakNav, 6, RoundingMode.HALF_UP).doubleValue();
    }

    /**
     * Kiểm tra số giây còn lại của Cooldown 10 phút cho 1 mã cổ phiếu.
     */
    public long getRemainingCooldownSeconds(String symbol) {
        String cleanSym = symbol.toUpperCase().trim();
        String key = COOLDOWN_REDIS_PREFIX + cleanSym;

        try {
            if (redisTemplate != null) {
                Long ttl = redisTemplate.getExpire(key, TimeUnit.SECONDS);
                if (ttl != null && ttl > 0) {
                    return ttl;
                }
            }
        } catch (Exception e) {
            log.trace("[RiskEngine] Redis unavailable for cooldown check, using local memory: {}", e.getMessage());
        }

        Instant expiry = localCooldownMap.get(cleanSym);
        if (expiry != null) {
            long sec = Duration.between(Instant.now(), expiry).getSeconds();
            if (sec > 0) return sec;
            localCooldownMap.remove(cleanSym);
        }
        return 0;
    }

    /**
     * Đánh dấu mã cổ phiếu vừa giao dịch vào Cooldown 10 phút (600 giây).
     */
    public void markTradeCooldown(String symbol) {
        String cleanSym = symbol.toUpperCase().trim();
        String key = COOLDOWN_REDIS_PREFIX + cleanSym;
        Instant expiry = Instant.now().plus(Duration.ofMinutes(COOLDOWN_MINUTES));
        localCooldownMap.put(cleanSym, expiry);

        try {
            if (redisTemplate != null) {
                redisTemplate.opsForValue().set(key, String.valueOf(Instant.now().toEpochMilli()),
                        COOLDOWN_MINUTES, TimeUnit.MINUTES);
            }
        } catch (Exception e) {
            log.trace("[RiskEngine] Could not write cooldown to Redis for {}: {}", cleanSym, e.getMessage());
        }
    }

    /**
     * Xóa trạng thái cooldown (phục vụ reset hoặc unit test).
     */
    public void clearCooldown(String symbol) {
        String cleanSym = symbol.toUpperCase().trim();
        localCooldownMap.remove(cleanSym);
        try {
            if (redisTemplate != null) {
                redisTemplate.delete(COOLDOWN_REDIS_PREFIX + cleanSym);
            }
        } catch (Exception ignored) {}
    }

    private RiskDecision recordDecision(RiskCheckRequest req, String ruleName, boolean accepted, String action, String reason) {
        try {
            RiskLog logEntry = RiskLog.builder()
                    .stockId(req.getStockId())
                    .symbol(req.getSymbol() != null ? req.getSymbol().toUpperCase() : null)
                    .signalType(req.getSignalType())
                    .ruleName(ruleName)
                    .decision(accepted ? "ACCEPT" : "REJECT")
                    .reason(reason)
                    .build();
            riskLogRepository.save(logEntry);
        } catch (Exception e) {
            log.warn("[RiskEngine] Failed to persist risk_log: {}", e.getMessage());
        }

        return RiskDecision.builder()
                .accepted(accepted)
                .ruleName(ruleName)
                .action(action)
                .reason(reason)
                .build();
    }

    private String formatVnd(BigDecimal amount) {
        if (amount == null) return "0";
        return String.format("%,d", amount.setScale(0, RoundingMode.HALF_UP).longValue());
    }
}
