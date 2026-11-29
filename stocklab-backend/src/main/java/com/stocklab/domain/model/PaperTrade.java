package com.stocklab.domain.model;

import jakarta.persistence.*;
import lombok.*;
import org.hibernate.annotations.CreationTimestamp;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * [P4-06] Entity ánh xạ bảng paper_trades — lưu lệnh giao dịch giả lập tự động của AI Bot.
 */
@Entity
@Table(name = "paper_trades", indexes = {
        @Index(name = "idx_paper_stock", columnList = "stock_id"),
        @Index(name = "idx_paper_status", columnList = "status"),
        @Index(name = "idx_paper_date", columnList = "opened_at")
})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PaperTrade {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "stock_id", nullable = false)
    private Long stockId;

    @Column(nullable = false, length = 10)
    private String symbol;

    @Column(nullable = false, length = 20)
    private String side; // BUY, SELL

    @Column(nullable = false)
    private Integer quantity;

    @Column(name = "entry_price", nullable = false, precision = 15, scale = 2)
    private BigDecimal entryPrice;

    @Column(name = "exit_price", precision = 15, scale = 2)
    private BigDecimal exitPrice;

    @Column(precision = 15, scale = 2)
    private BigDecimal pnl;

    @Column(name = "pnl_percent")
    private Double pnlPercent;

    @Column(name = "signal_confidence")
    private Double signalConfidence;

    @Column(name = "model_version", length = 20)
    @Builder.Default
    private String modelVersion = "v1";

    @Column(nullable = false, length = 20)
    @Builder.Default
    private String status = "OPEN"; // OPEN, CLOSED

    @CreationTimestamp
    @Column(name = "opened_at", nullable = false, updatable = false)
    private LocalDateTime openedAt;

    @Column(name = "closed_at")
    private LocalDateTime closedAt;
}
