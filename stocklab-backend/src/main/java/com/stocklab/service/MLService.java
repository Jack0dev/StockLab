package com.stocklab.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.stocklab.domain.model.Stock;
import com.stocklab.infrastructure.repository.StockRepository;
import com.stocklab.presentation.dto.ApiResponse;
import com.stocklab.presentation.dto.SignalResponse;
import com.stocklab.presentation.dto.TechnicalIndicatorsResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.util.retry.Retry;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;

/**
 * [P3-08 .. P3-11] MLService — Tích hợp Spring Boot <-> FastAPI ML Service.
 * - Gọi /predict và /predict/batch với WebClient (timeout 5s, retry 3x).
 * - Cache Redis TTL = 5 phút (signal:v1:{TICKER}).
 * - Circuit Breaker: Nếu FastAPI không phản hồi, trả về bản cache gần nhất từ Redis
 *   hoặc tự động tính tín hiệu kỹ thuật dự phòng (RSI + MACD + SMA + Bollinger) từ DB.
 */
@Service
@Slf4j
public class MLService {

    private static final String SIGNAL_CACHE_PREFIX = "signal:v1:";
    private static final long CACHE_TTL_MINUTES = 5;

    private final WebClient webClient;
    private final StringRedisTemplate redisTemplate;
    private final StockRepository stockRepository;
    private final TechnicalIndicatorService technicalIndicatorService;
    private final ObjectMapper objectMapper;

    private final int timeoutSeconds;
    private final int retryCount;

    public MLService(
            @Value("${app.ml.service-url:http://localhost:8000}") String mlServiceUrl,
            @Value("${app.ml.timeout-seconds:5}") int timeoutSeconds,
            @Value("${app.ml.retry-count:3}") int retryCount,
            StringRedisTemplate redisTemplate,
            StockRepository stockRepository,
            TechnicalIndicatorService technicalIndicatorService,
            ObjectMapper objectMapper) {
        this.webClient = WebClient.builder()
                .baseUrl(mlServiceUrl)
                .build();
        this.timeoutSeconds = timeoutSeconds;
        this.retryCount = retryCount;
        this.redisTemplate = redisTemplate;
        this.stockRepository = stockRepository;
        this.technicalIndicatorService = technicalIndicatorService;
        this.objectMapper = objectMapper;
    }

    /**
     * Lấy tín hiệu dự báo ML cho 1 mã cổ phiếu.
     */
    public SignalResponse getSignalByTicker(String ticker) {
        String cleanTicker = ticker.toUpperCase().trim();
        Stock stock = stockRepository.findByTicker(cleanTicker).orElse(null);

        // 1. Kiểm tra Redis cache (TTL 5 phút)
        SignalResponse cached = getFromRedisCache(cleanTicker);
        if (cached != null) {
            enrichWithStockInfo(cached, stock);
            return cached;
        }

        // 2. Gọi FastAPI /predict với retry & timeout
        try {
            String rawJson = webClient.post()
                    .uri("/predict")
                    .contentType(MediaType.APPLICATION_JSON)
                    .bodyValue(Map.of("symbol", cleanTicker))
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(timeoutSeconds))
                    .retryWhen(Retry.fixedDelay(Math.max(1, retryCount - 1), Duration.ofMillis(300)))
                    .block();

            if (rawJson != null) {
                JsonNode node = objectMapper.readTree(rawJson);
                if (!node.has("error") && node.has("signal") && !node.get("signal").isNull()) {
                    SignalResponse response = parseFastApiNode(node, stock, false);
                    saveToRedisCache(cleanTicker, response);
                    return response;
                }
            }
        } catch (Exception e) {
            log.debug("[MLService] FastAPI unavailable for {}: {}. Using circuit breaker fallback.", cleanTicker, e.getMessage());
        }

        // 3. Circuit Breaker Fallback: tính toán dựa trên chỉ số kỹ thuật thực tế trong DB
        SignalResponse fallback = computeTechnicalFallbackSignal(cleanTicker, stock);
        saveToRedisCache(cleanTicker, fallback);
        return fallback;
    }

    /**
     * Lấy danh sách tín hiệu ML cho toàn bộ cổ phiếu đang niêm yết (trừ token nội bộ SLP).
     */
    public List<SignalResponse> getAllSignals() {
        List<Stock> stocks = stockRepository.findAll().stream()
                .filter(Stock::isActive)
                .filter(s -> !"SLP".equalsIgnoreCase(s.getTicker()))
                .sorted(Comparator.comparing(Stock::getTicker))
                .collect(Collectors.toList());

        Map<String, Stock> stockMap = stocks.stream()
                .collect(Collectors.toMap(s -> s.getTicker().toUpperCase(), s -> s, (a, b) -> a));

        List<String> allSymbols = new ArrayList<>(stockMap.keySet());
        Map<String, SignalResponse> resultMap = new LinkedHashMap<>();
        List<String> missingSymbols = new ArrayList<>();

        // 1. Đọc từ Redis cache trước
        for (String sym : allSymbols) {
            SignalResponse cached = getFromRedisCache(sym);
            if (cached != null) {
                enrichWithStockInfo(cached, stockMap.get(sym));
                resultMap.put(sym, cached);
            } else {
                missingSymbols.add(sym);
            }
        }

        if (missingSymbols.isEmpty()) {
            return new ArrayList<>(resultMap.values());
        }

        // 2. Gọi FastAPI /predict/batch cho các mã chưa có trong cache
        try {
            String rawJson = webClient.post()
                    .uri("/predict/batch")
                    .contentType(MediaType.APPLICATION_JSON)
                    .bodyValue(Map.of("symbols", missingSymbols))
                    .retrieve()
                    .bodyToMono(String.class)
                    .timeout(Duration.ofSeconds(timeoutSeconds))
                    .retryWhen(Retry.fixedDelay(Math.max(1, retryCount - 1), Duration.ofMillis(300)))
                    .block();

            if (rawJson != null) {
                JsonNode root = objectMapper.readTree(rawJson);
                JsonNode predictions = root.get("predictions");
                if (predictions != null && predictions.isArray()) {
                    for (JsonNode node : predictions) {
                        String sym = node.has("symbol") ? node.get("symbol").asText().toUpperCase() : null;
                        if (sym != null && !node.has("error") && node.has("signal") && !node.get("signal").isNull()) {
                            SignalResponse sig = parseFastApiNode(node, stockMap.get(sym), false);
                            saveToRedisCache(sym, sig);
                            resultMap.put(sym, sig);
                        }
                    }
                }
            }
        } catch (Exception e) {
            log.debug("[MLService] FastAPI batch predict unavailable: {}. Falling back to local indicator engine.", e.getMessage());
        }

        // 3. Fallback cho các mã vẫn chưa có kết quả
        for (String sym : missingSymbols) {
            if (!resultMap.containsKey(sym)) {
                SignalResponse fallback = computeTechnicalFallbackSignal(sym, stockMap.get(sym));
                saveToRedisCache(sym, fallback);
                resultMap.put(sym, fallback);
            }
        }

        // Đảm bảo giữ đúng thứ tự chữ cái theo danh sách cổ phiếu
        return allSymbols.stream()
                .map(resultMap::get)
                .filter(Objects::nonNull)
                .collect(Collectors.toList());
    }

    // ===== Helpers =====

    private SignalResponse parseFastApiNode(JsonNode node, Stock stock, boolean isFallback) {
        String symbol = node.path("symbol").asText("").toUpperCase();
        String signal = node.path("signal").asText("HOLD").toUpperCase();
        double confidence = node.path("confidence").asDouble(0.5);
        String tradingDate = node.path("trading_date").asText(LocalDate.now().toString());
        String modelVersion = node.path("model_version").asText("xgboost-v1");

        Map<String, Double> probs = new LinkedHashMap<>();
        JsonNode probNode = node.get("probabilities");
        if (probNode != null && probNode.isObject()) {
            probs.put("BUY", probNode.path("BUY").asDouble(0.33));
            probs.put("HOLD", probNode.path("HOLD").asDouble(0.34));
            probs.put("SELL", probNode.path("SELL").asDouble(0.33));
        } else {
            probs.put("BUY", "BUY".equals(signal) ? confidence : (1.0 - confidence) / 2);
            probs.put("HOLD", "HOLD".equals(signal) ? confidence : (1.0 - confidence) / 2);
            probs.put("SELL", "SELL".equals(signal) ? confidence : (1.0 - confidence) / 2);
        }

        List<String> reasons = new ArrayList<>();
        JsonNode reasonsNode = node.get("reasons");
        if (reasonsNode != null && reasonsNode.isArray()) {
            for (JsonNode r : reasonsNode) {
                reasons.add(r.asText());
            }
        }

        SignalResponse response = SignalResponse.builder()
                .symbol(symbol)
                .stockId(stock != null ? stock.getId() : node.path("stock_id").asLong(0))
                .signal(signal)
                .confidence(confidence)
                .probabilities(probs)
                .tradingDate(tradingDate)
                .modelVersion(modelVersion)
                .reasons(reasons)
                .fallback(isFallback)
                .build();

        enrichWithStockInfo(response, stock);
        return response;
    }

    /**
     * Tính toán tín hiệu dự phòng thông minh từ dữ liệu lịch sử 380 ngày trong DB
     * khi FastAPI ML Service chưa được bật.
     */
    private SignalResponse computeTechnicalFallbackSignal(String ticker, Stock stock) {
        ApiResponse<TechnicalIndicatorsResponse> indRes = technicalIndicatorService.getIndicators(ticker);
        double buyScore = 0.33;
        double sellScore = 0.33;
        double holdScore = 0.34;
        List<String> reasons = new ArrayList<>();

        if (indRes != null && indRes.isSuccess() && indRes.getData() != null) {
            TechnicalIndicatorsResponse ind = indRes.getData();
            double score = 0.0; // -1.0 (Strong Sell) -> +1.0 (Strong Buy)

            // 1. Phân tích RSI (14)
            Double rsi = ind.getRsi14();
            if (rsi != null) {
                if (rsi < 32) {
                    score += 0.35;
                    reasons.add(String.format("RSI(14) = %.1f tiến vào vùng quá bán (tín hiệu hồi phục kỹ thuật)", rsi));
                } else if (rsi < 45) {
                    score += 0.15;
                    reasons.add(String.format("RSI(14) = %.1f ở vùng tích lũy tích cực", rsi));
                } else if (rsi > 70) {
                    score -= 0.35;
                    reasons.add(String.format("RSI(14) = %.1f tiến vào vùng quá mua (áp lực chốt lời ngắn hạn)", rsi));
                } else if (rsi > 58) {
                    score += 0.20;
                    reasons.add(String.format("RSI(14) = %.1f duy trì xung lực tăng trưởng", rsi));
                } else {
                    reasons.add(String.format("RSI(14) = %.1f cân bằng ở vùng trung tính", rsi));
                }
            }

            // 2. Phân tích MACD & Histogram
            Double macd = ind.getMacdLine();
            Double sigLine = ind.getSignalLine();
            Double hist = ind.getHistogram();
            if (macd != null && sigLine != null && hist != null) {
                if (macd > sigLine && hist > 0) {
                    score += 0.30;
                    reasons.add(String.format("MACD (%.0f) cắt lên đường Signal (%.0f), Histogram dương (+%.0f)", macd, sigLine, hist));
                } else if (macd < sigLine && hist < 0) {
                    score -= 0.30;
                    reasons.add(String.format("MACD (%.0f) nằm dưới đường Signal (%.0f), xu hướng điều chỉnh", macd, sigLine));
                }
            }

            // 3. Phân tích SMA20 & SMA50
            BigDecimal price = ind.getCurrentPrice();
            BigDecimal sma20 = ind.getSma20();
            BigDecimal sma50 = ind.getSma50();
            if (price != null && sma20 != null && sma50 != null) {
                if (price.compareTo(sma20) > 0 && sma20.compareTo(sma50) > 0) {
                    score += 0.25;
                    reasons.add("Giá vượt trên SMA20 & SMA50 (Cấu trúc xu hướng tăng trung hạn)");
                } else if (price.compareTo(sma20) < 0 && sma20.compareTo(sma50) < 0) {
                    score -= 0.25;
                    reasons.add("Giá vận động dưới SMA20 & SMA50 (Áp lực cản trung hạn)");
                } else {
                    reasons.add("Giá dao động quanh cụm đường trung bình SMA20/SMA50");
                }
            }

            // 4. Phân tích khối lượng đột biến
            Double volRatio = ind.getVolumeRatio();
            if (volRatio != null && volRatio > 1.25) {
                if (score >= 0) {
                    score += 0.12;
                    reasons.add(String.format("Dòng tiền gia tăng mạnh (KL gấp %.2fx trung bình 20 phiên)", volRatio));
                } else {
                    score -= 0.10;
                    reasons.add(String.format("Áp lực bán gia tăng (KL gấp %.2fx trung bình 20 phiên)", volRatio));
                }
            }

            // Chuẩn hóa xác suất BUY / HOLD / SELL
            score = Math.max(-0.85, Math.min(0.85, score));
            if (score >= 0.22) {
                buyScore = Math.min(0.86, 0.52 + score * 0.40);
                sellScore = Math.max(0.05, (1.0 - buyScore) * 0.35);
                holdScore = Math.max(0.05, 1.0 - buyScore - sellScore);
            } else if (score <= -0.22) {
                sellScore = Math.min(0.84, 0.50 + Math.abs(score) * 0.40);
                buyScore = Math.max(0.05, (1.0 - sellScore) * 0.35);
                holdScore = Math.max(0.05, 1.0 - sellScore - buyScore);
            } else {
                holdScore = 0.54 + (0.22 - Math.abs(score)) * 0.6;
                buyScore = (1.0 - holdScore) * (score >= 0 ? 0.58 : 0.42);
                sellScore = Math.max(0.05, 1.0 - holdScore - buyScore);
            }
        } else {
            reasons.add("Chưa đủ chuỗi lịch sử 14 phiên, khuyến nghị theo dõi thêm");
        }

        buyScore = round4(buyScore);
        holdScore = round4(holdScore);
        sellScore = round4(Math.max(0.01, 1.0 - buyScore - holdScore));

        String signal = "HOLD";
        double confidence = holdScore;
        if (buyScore >= holdScore && buyScore >= sellScore) {
            signal = "BUY";
            confidence = buyScore;
        } else if (sellScore >= holdScore && sellScore > buyScore) {
            signal = "SELL";
            confidence = sellScore;
        }

        Map<String, Double> probs = new LinkedHashMap<>();
        probs.put("BUY", buyScore);
        probs.put("HOLD", holdScore);
        probs.put("SELL", sellScore);

        SignalResponse response = SignalResponse.builder()
                .symbol(ticker)
                .stockId(stock != null ? stock.getId() : null)
                .signal(signal)
                .confidence(confidence)
                .probabilities(probs)
                .tradingDate(LocalDate.now().toString())
                .modelVersion("v1-quant")
                .reasons(reasons.stream().limit(3).collect(Collectors.toList()))
                .fallback(true)
                .build();

        enrichWithStockInfo(response, stock);
        return response;
    }

    private void enrichWithStockInfo(SignalResponse sig, Stock stock) {
        if (sig == null || stock == null) return;
        sig.setStockId(stock.getId());
        sig.setCompanyName(stock.getCompanyName());
        sig.setExchange(stock.getExchange());
        sig.setCurrentPrice(stock.getCurrentPrice());
        sig.setChange(stock.getChange());
        sig.setChangePercent(stock.getChangePercent() != null ? stock.getChangePercent().doubleValue() : 0.0);
    }

    private SignalResponse getFromRedisCache(String ticker) {
        try {
            String json = redisTemplate.opsForValue().get(SIGNAL_CACHE_PREFIX + ticker);
            if (json != null) {
                return objectMapper.readValue(json, SignalResponse.class);
            }
        } catch (Exception e) {
            log.trace("[MLService] Redis cache miss/unavailable for {}: {}", ticker, e.getMessage());
        }
        return null;
    }

    private void saveToRedisCache(String ticker, SignalResponse signal) {
        try {
            String json = objectMapper.writeValueAsString(signal);
            redisTemplate.opsForValue().set(SIGNAL_CACHE_PREFIX + ticker, json, CACHE_TTL_MINUTES, TimeUnit.MINUTES);
        } catch (Exception e) {
            log.trace("[MLService] Could not write signal to Redis for {}: {}", ticker, e.getMessage());
        }
    }

    private double round4(double val) {
        return Math.round(val * 10000.0) / 10000.0;
    }
}
