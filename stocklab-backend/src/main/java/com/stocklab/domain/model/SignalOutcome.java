package com.stocklab.domain.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * [P0-07 / P4-09] Entity ánh xạ bảng signal_outcomes — lưu kết quả thực tế sau 5 ngày (actual_return_5d).
 */
@Entity
@Table(name = "signal_outcomes", indexes = {
        @Index(name = "idx_outcomes_date", columnList = "outcome_date")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class SignalOutcome {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "prediction_id", nullable = false, unique = true)
    private Long predictionId;

    @Column(name = "outcome_price", precision = 15, scale = 2)
    private BigDecimal outcomePrice;

    @Column(name = "outcome_date")
    private LocalDate outcomeDate;

    @Column(name = "actual_return_5d")
    private Double actualReturn5d;

    @Column(name = "actual_label", length = 20)
    private String actualLabel; // BUY, SELL, HOLD

    @CreationTimestamp
    @Column(name = "evaluated_at", updatable = false)
    private LocalDateTime evaluatedAt;
}
