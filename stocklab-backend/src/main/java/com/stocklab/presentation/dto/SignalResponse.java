package com.stocklab.presentation.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * [P3-08 / P3-12] DTO cho tín hiệu dự báo ML của cổ phiếu.
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SignalResponse {
    private String symbol;
    private Long stockId;
    private String companyName;
    private String exchange;
    private BigDecimal currentPrice;
    private BigDecimal change;
    private Double changePercent;
    private String signal; // BUY | HOLD | SELL
    private Double confidence; // 0.0 -> 1.0
    private Map<String, Double> probabilities; // {"BUY": 0.65, "HOLD": 0.20, "SELL": 0.15}
    private String tradingDate;
    private String modelVersion;
    private List<String> reasons;
    private boolean fallback; // true nếu lấy từ cache dự phòng hoặc rule-based khi FastAPI tắt
}
