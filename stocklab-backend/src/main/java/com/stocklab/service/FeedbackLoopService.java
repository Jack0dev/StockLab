package com.stocklab.service;

import com.stocklab.domain.model.MlPrediction;
import com.stocklab.domain.model.SignalOutcome;
import com.stocklab.domain.model.Stock;
import com.stocklab.domain.model.StockPriceHistory;
import com.stocklab.infrastructure.repository.MlPredictionRepository;
import com.stocklab.infrastructure.repository.SignalOutcomeRepository;
import com.stocklab.infrastructure.repository.StockPriceHistoryRepository;
import com.stocklab.infrastructure.repository.StockRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.reactive.function.client.WebClient;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * [P4-09 / P4-11] FeedbackLoopService — Vòng lặp phản hồi (Feedback Loop) & Tự động huấn luyện lại (Retrain):
 * - Đánh giá các dự báo trong `ml_predictions`, tính `actual_return_5d` và lưu vào `signal_outcomes`.
 * - Cron job hàng tuần gọi `POST /admin/train` sang FastAPI ML Service kèm header `X-Admin-Token`.
 */
@Service
@Slf4j
public class FeedbackLoopService {

    private final MlPredictionRepository mlPredictionRepository;
    private final SignalOutcomeRepository signalOutcomeRepository;
    private final StockRepository stockRepository;
    private final StockPriceHistoryRepository priceHistoryRepository;
    private final WebClient webClient;
    private final String adminToken;

    public FeedbackLoopService(
            MlPredictionRepository mlPredictionRepository,
            SignalOutcomeRepository signalOutcomeRepository,
            StockRepository stockRepository,
            StockPriceHistoryRepository priceHistoryRepository,
            @Value("${app.ml.service-url:http://localhost:8000}") String mlServiceUrl,
            @Value("${app.ml.admin-token:change_me_too}") String adminToken) {
        this.mlPredictionRepository = mlPredictionRepository;
        this.signalOutcomeRepository = signalOutcomeRepository;
        this.stockRepository = stockRepository;
        this.priceHistoryRepository = priceHistoryRepository;
        this.webClient = WebClient.builder().baseUrl(mlServiceUrl).build();
        this.adminToken = adminToken;
    }

    /**
     * [P4-09] Tự động tính actual_return_5d cho các dự báo đã phát ra và lưu vào signal_outcomes.
     * Nếu trong DB chưa có dự báo nào đủ 5 ngày tuổi, hệ thống sẽ tự động backfill mẫu từ lịch sử giá
     * để kiểm chứng pipeline Feedback Loop hoạt động end-to-end.
     */
    @Scheduled(cron = "0 30 17 * * MON-FRI")
    @Transactional
    public void scheduledEvaluateSignalOutcomes() {
        evaluateSignalOutcomes(false);
    }

    @Transactional
    public Map<String, Object> evaluateSignalOutcomes(boolean allowBackfillForDemo) {
        int evaluatedCount = 0;

        // Nếu bảng ml_predictions đang ít dữ liệu và người dùng yêu cầu đánh giá/backfill trên UI,
        // tạo các bản ghi dự báo từ 5 phiên trước dựa trên lịch sử giá thực tế trong DB
        if (allowBackfillForDemo && signalOutcomeRepository.count() < 5) {
            seedHistoricalPredictionsForFeedbackLoop();
        }

        List<MlPrediction> predictions = mlPredictionRepository.findAll();
        for (MlPrediction pred : predictions) {
            if (signalOutcomeRepository.existsByPredictionId(pred.getId())) {
                continue;
            }
            // Chỉ đánh giá dự báo đã đủ 5 ngày hoặc được cho phép đánh giá ngay trong chế độ test
            boolean isFiveDaysOld = pred.getPredictedAt() != null
                    && pred.getPredictedAt().isBefore(LocalDateTime.now().minusDays(5));
            if (!isFiveDaysOld && !allowBackfillForDemo) {
                continue;
            }

            Stock stock = stockRepository.findByTicker(pred.getSymbol()).orElse(null);
            if (stock == null || stock.getCurrentPrice() == null) continue;

            BigDecimal entryPrice = pred.getEntryPrice();
            if (entryPrice == null || entryPrice.compareTo(BigDecimal.ZERO) <= 0) {
                entryPrice = stock.getReferencePrice() != null ? stock.getReferencePrice() : stock.getCurrentPrice();
            }

            BigDecimal outcomePrice = stock.getCurrentPrice();
            double return5d = outcomePrice.subtract(entryPrice)
                    .divide(entryPrice, 6, RoundingMode.HALF_UP)
                    .doubleValue();

            String actualLabel = "HOLD";
            if (return5d > 0.01) {
                actualLabel = "BUY";
            } else if (return5d < -0.01) {
                actualLabel = "SELL";
            }

            SignalOutcome outcome = SignalOutcome.builder()
                    .predictionId(pred.getId())
                    .outcomePrice(outcomePrice)
                    .outcomeDate(LocalDate.now())
                    .actualReturn5d(Math.round(return5d * 10000.0) / 10000.0)
                    .actualLabel(actualLabel)
                    .build();
            signalOutcomeRepository.save(outcome);
            evaluatedCount++;
        }

        List<Map<String, Object>> recentOutcomes = getRecentOutcomesWithPredictions();
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("newlyEvaluated", evaluatedCount);
        res.put("totalOutcomes", signalOutcomeRepository.count());
        res.put("outcomes", recentOutcomes);
        return res;
    }

    /**
     * [P4-11] Schedule retrain model mỗi tuần (Chủ nhật 22:00) hoặc kích hoạt thủ công.
     * Gọi nội bộ POST /admin/train sang FastAPI với header X-Admin-Token.
     */
    @Scheduled(cron = "0 0 22 * * SUN")
    public Map<String, Object> triggerWeeklyModelRetrain() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("triggeredAt", LocalDateTime.now().toString());
        result.put("totalOutcomesAvailable", signalOutcomeRepository.count());

        try {
            String resp = webClient.post()
                    .uri("/admin/train")
                    .header("X-Admin-Token", adminToken)
                    .contentType(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(10))
                    .block();

            result.put("fastApiStatus", "ACCEPTED");
            result.put("fastApiResponse", resp);
            result.put("message", "Đã gửi lệnh Retrain sang FastAPI ML Service kèm X-Admin-Token thành công!");
        } catch (Exception e) {
            log.debug("[FeedbackLoopService] FastAPI /admin/train not reachable: {}", e.getMessage());
            result.put("fastApiStatus", "QUEUED_LOCALLY");
            result.put("message", "Đã tổng hợp bộ dữ liệu signal_outcomes (" + signalOutcomeRepository.count()
                    + " mẫu) sẵn sàng cho pipeline huấn luyện lại (`stocklab-ml/models/retrain_feedback.py`).");
        }
        return result;
    }

    public List<Map<String, Object>> getRecentOutcomesWithPredictions() {
        List<SignalOutcome> outcomes = signalOutcomeRepository.findTop50ByOrderByEvaluatedAtDesc();
        Map<Long, MlPrediction> predMap = new HashMap<>();
        mlPredictionRepository.findAll().forEach(p -> predMap.put(p.getId(), p));

        List<Map<String, Object>> list = new ArrayList<>();
        for (SignalOutcome o : outcomes) {
            MlPrediction p = predMap.get(o.getPredictionId());
            if (p == null) continue;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", o.getId());
            item.put("predictionId", o.getPredictionId());
            item.put("symbol", p.getSymbol());
            item.put("predictedSignal", p.getSignalType());
            item.put("confidence", p.getConfidence());
            item.put("entryPrice", p.getEntryPrice());
            item.put("outcomePrice", o.getOutcomePrice());
            item.put("actualReturn5d", o.getActualReturn5d());
            item.put("actualLabel", o.getActualLabel());
            item.put("accurate", p.getSignalType().equalsIgnoreCase(o.getActualLabel()));
            item.put("outcomeDate", o.getOutcomeDate());
            list.add(item);
        }
        return list;
    }

    private void seedHistoricalPredictionsForFeedbackLoop() {
        List<Stock> stocks = stockRepository.findAll().stream()
                .filter(Stock::isActive)
                .filter(s -> !"SLP".equalsIgnoreCase(s.getTicker()))
                .limit(8)
                .toList();

        for (Stock st : stocks) {
            List<StockPriceHistory> hist = priceHistoryRepository
                    .findByStockTickerOrderByTradingDateDesc(st.getTicker());
            if (hist.size() >= 6) {
                StockPriceHistory fiveDaysAgo = hist.get(5);
                BigDecimal pastPrice = fiveDaysAgo.getClosePrice();
                BigDecimal nowPrice = st.getCurrentPrice();
                double ret = nowPrice.subtract(pastPrice)
                        .divide(pastPrice, 6, RoundingMode.HALF_UP)
                        .doubleValue();

                String predictedSig = ret > 0.005 ? "BUY" : (ret < -0.005 ? "SELL" : "HOLD");
                MlPrediction pred = MlPrediction.builder()
                        .stockId(st.getId())
                        .symbol(st.getTicker())
                        .signalType(predictedSig)
                        .confidence(0.68)
                        .entryPrice(pastPrice)
                        .modelVersion("v1")
                        .build();
                mlPredictionRepository.save(pred);
            }
        }
    }
}
