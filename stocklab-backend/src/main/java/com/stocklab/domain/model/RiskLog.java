package com.stocklab.domain.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.time.LocalDateTime;

/**
 * [P4-02] Entity ánh xạ bảng risk_logs — lưu lại mọi quyết định ACCEPT / REJECT của RiskEngine.
 */
@Entity
@Table(name = "risk_logs", indexes = {
        @Index(name = "idx_risk_logs_stock", columnList = "stock_id"),
        @Index(name = "idx_risk_logs_decision", columnList = "decision"),
        @Index(name = "idx_risk_logs_date", columnList = "created_at")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RiskLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "stock_id")
    private Long stockId;

    @Column(length = 10)
    private String symbol;

    @Column(name = "signal_type", length = 20)
    private String signalType; // BUY, SELL, HOLD

    @Column(name = "rule_name", nullable = false, length = 50)
    private String ruleName;

    @Column(nullable = false, length = 20)
    private String decision; // ACCEPT, REJECT

    @Column(columnDefinition = "TEXT")
    private String reason;

    @CreationTimestamp
    @Column(name = "created_at", updatable = false)
    private LocalDateTime createdAt;
}
