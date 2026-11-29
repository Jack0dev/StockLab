package com.stocklab.domain.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * [P0-06 / P4-09] Entity ánh xạ bảng ml_predictions — lưu lịch sử tín hiệu AI đã phát ra.
 */
@Entity
@Table(name = "ml_predictions", indexes = {
        @Index(name = "idx_predictions_stock", columnList = "stock_id"),
        @Index(name = "idx_predictions_symbol", columnList = "symbol"),
        @Index(name = "idx_predictions_date", columnList = "predicted_at")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MlPrediction {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "stock_id", nullable = false)
    private Long stockId;

    @Column(nullable = false, length = 10)
    private String symbol;

    @Column(name = "signal_type", nullable = false, length = 20)
    private String signalType; // BUY, SELL, HOLD

    @Column(nullable = false)
    private Double confidence;

    @Column(name = "entry_price", precision = 15, scale = 2)
    private BigDecimal entryPrice;

    @CreationTimestamp
    @Column(name = "predicted_at", nullable = false, updatable = false)
    private LocalDateTime predictedAt;

    @Column(name = "model_version", nullable = false, length = 20)
    @Builder.Default
    private String modelVersion = "v1";
}
