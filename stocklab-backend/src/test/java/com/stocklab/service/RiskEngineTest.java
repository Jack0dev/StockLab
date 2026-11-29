package com.stocklab.service;

import com.stocklab.domain.model.RiskLog;
import com.stocklab.infrastructure.repository.RiskLogRepository;
import com.stocklab.service.RiskEngine.RiskCheckRequest;
import com.stocklab.service.RiskEngine.RiskDecision;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;

/**
 * Unit Test kiểm chứng đầy đủ 6 quy tắc của RiskEngine (Definition of Done - Phase 4).
 */
@ExtendWith(MockitoExtension.class)
class RiskEngineTest {

    @Mock
    private RiskLogRepository riskLogRepository;

    @Mock
    private StringRedisTemplate redisTemplate;

    private RiskEngine riskEngine;

    @BeforeEach
    void setUp() {
        lenient().when(riskLogRepository.save(any(RiskLog.class))).thenAnswer(i -> i.getArgument(0));
        riskEngine = new RiskEngine(riskLogRepository, redisTemplate);
    }

    @Test
    void shouldAcceptValidBuyOrderPassingAllRules() {
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(1L)
                .symbol("VCB")
                .signalType("BUY")
                .portfolioTotalValue(BigDecimal.valueOf(100_000_000)) // NAV 100 triệu
                .peakPortfolioValue(BigDecimal.valueOf(100_000_000))
                .cashAvailable(BigDecimal.valueOf(80_000_000))        // Tiền mặt 80 triệu
                .currentPositionValue(BigDecimal.ZERO)
                .orderValue(BigDecimal.valueOf(8_000_000))            // Đặt 8 triệu (8% NAV <= 10%, 10% Cash <= 20%)
                .build();

        RiskDecision decision = riskEngine.evaluate(req);
        assertTrue(decision.isAccepted());
        assertEquals("ALL_RULES_PASSED", decision.getRuleName());
        assertEquals("BUY", decision.getAction());
    }

    @Test
    void shouldRejectWhenMaxPositionSizeExceeded() {
        // Rule 1: Max Position Size > 10% NAV
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(1L)
                .symbol("FPT")
                .signalType("BUY")
                .portfolioTotalValue(BigDecimal.valueOf(100_000_000))
                .peakPortfolioValue(BigDecimal.valueOf(100_000_000))
                .cashAvailable(BigDecimal.valueOf(90_000_000))
                .currentPositionValue(BigDecimal.valueOf(5_000_000))
                .orderValue(BigDecimal.valueOf(7_000_000)) // Tổng 12 triệu > 10% của 100 triệu
                .build();

        RiskDecision decision = riskEngine.evaluate(req);
        assertFalse(decision.isAccepted());
        assertEquals("MAX_POSITION_SIZE", decision.getRuleName());
    }

    @Test
    void shouldRejectWhenMaxOrderValueExceeds20PercentCash() {
        // Rule 2: Max Order Value > 20% Cash Available
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(2L)
                .symbol("HPG")
                .signalType("BUY")
                .portfolioTotalValue(BigDecimal.valueOf(100_000_000))
                .peakPortfolioValue(BigDecimal.valueOf(100_000_000))
                .cashAvailable(BigDecimal.valueOf(20_000_000)) // Tiền mặt còn 20 triệu -> tối đa 4 triệu/lệnh
                .currentPositionValue(BigDecimal.ZERO)
                .orderValue(BigDecimal.valueOf(5_000_000))     // Đặt 5 triệu > 20% của 20 triệu
                .build();

        RiskDecision decision = riskEngine.evaluate(req);
        assertFalse(decision.isAccepted());
        assertEquals("MAX_ORDER_VALUE", decision.getRuleName());
    }

    @Test
    void shouldTriggerStopLossWhenUnrealizedPnlDropsBelowMinus5Percent() {
        // Rule 3: Stop Loss <= -5%
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(3L)
                .symbol("TCB")
                .signalType("HOLD")
                .unrealizedPnlRatio(-0.062) // -6.2% <= -5%
                .build();

        RiskDecision decision = riskEngine.evaluate(req);
        assertTrue(decision.isAccepted());
        assertEquals("STOP_LOSS", decision.getRuleName());
        assertEquals("SELL", decision.getAction());
    }

    @Test
    void shouldTriggerTakeProfitWhenUnrealizedPnlExceeds10Percent() {
        // Rule 4: Take Profit >= +10%
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(4L)
                .symbol("MBB")
                .signalType("HOLD")
                .unrealizedPnlRatio(0.115) // +11.5% >= +10%
                .build();

        RiskDecision decision = riskEngine.evaluate(req);
        assertTrue(decision.isAccepted());
        assertEquals("TAKE_PROFIT", decision.getRuleName());
        assertEquals("SELL", decision.getAction());
    }

    @Test
    void shouldRejectBuyWhenMaxDrawdownExceeds20Percent() {
        // Rule 5: Max Drawdown > 20%
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(5L)
                .symbol("VNM")
                .signalType("BUY")
                .peakPortfolioValue(BigDecimal.valueOf(100_000_000))
                .portfolioTotalValue(BigDecimal.valueOf(78_000_000)) // Giảm 22% > 20%
                .cashAvailable(BigDecimal.valueOf(50_000_000))
                .orderValue(BigDecimal.valueOf(5_000_000))
                .build();

        RiskDecision decision = riskEngine.evaluate(req);
        assertFalse(decision.isAccepted());
        assertEquals("MAX_DRAWDOWN", decision.getRuleName());
    }

    @Test
    void shouldRejectSecondTradeWithin10MinuteCooldown() {
        // Rule 6: Trade Cooldown (10 phút)
        RiskCheckRequest req = RiskCheckRequest.builder()
                .stockId(6L)
                .symbol("SSI")
                .signalType("BUY")
                .portfolioTotalValue(BigDecimal.valueOf(100_000_000))
                .peakPortfolioValue(BigDecimal.valueOf(100_000_000))
                .cashAvailable(BigDecimal.valueOf(80_000_000))
                .currentPositionValue(BigDecimal.ZERO)
                .orderValue(BigDecimal.valueOf(5_000_000))
                .build();

        RiskDecision first = riskEngine.evaluate(req);
        assertTrue(first.isAccepted());

        // Lần thứ 2 ngay lập tức trên cùng mã SSI -> Bị chặn bởi Cooldown
        RiskDecision second = riskEngine.evaluate(req);
        assertFalse(second.isAccepted());
        assertEquals("TRADE_COOLDOWN", second.getRuleName());
    }
}
