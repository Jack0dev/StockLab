package com.stocklab.presentation.controller;

import com.stocklab.domain.model.PaperTrade;
import com.stocklab.presentation.dto.ApiResponse;
import com.stocklab.service.AutoTradingService;
import com.stocklab.service.FeedbackLoopService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * [Phase 4] AutoTradingController — REST API cho Risk Engine, Paper Trading Bot và Feedback Loop.
 */
@RestController
@RequestMapping("/api/auto-trading")
@RequiredArgsConstructor
public class AutoTradingController {

    private final AutoTradingService autoTradingService;
    private final FeedbackLoopService feedbackLoopService;

    @GetMapping("/dashboard")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getDashboard() {
        Map<String, Object> state = new LinkedHashMap<>(autoTradingService.getDashboardState());
        state.put("signalOutcomes", feedbackLoopService.getRecentOutcomesWithPredictions());
        return ResponseEntity.ok(ApiResponse.success("Lấy dữ liệu Risk Engine & Paper Trading thành công", state));
    }

    @PostMapping("/run-cycle")
    public ResponseEntity<ApiResponse<Map<String, Object>>> runCycleNow() {
        Map<String, Object> summary = autoTradingService.runTradingCycle(true);
        return ResponseEntity.ok(ApiResponse.success("Đã thực thi chu kỳ quét tín hiệu AI & Risk Engine", summary));
    }

    @PutMapping("/toggle")
    public ResponseEntity<ApiResponse<Map<String, Object>>> toggleBot() {
        boolean enabled = autoTradingService.toggleAutoBot();
        return ResponseEntity.ok(ApiResponse.success(
                enabled ? "Đã bật AI Auto Paper Trading Bot" : "Đã tạm dừng AI Auto Paper Trading Bot",
                Map.of("botEnabled", enabled)));
    }

    @PostMapping("/positions/{id}/close")
    public ResponseEntity<ApiResponse<PaperTrade>> closePosition(@PathVariable Long id) {
        PaperTrade closed = autoTradingService.closePositionById(id);
        return ResponseEntity.ok(ApiResponse.success("Đã đóng vị thế giả lập #" + id, closed));
    }

    @PostMapping("/feedback/evaluate")
    public ResponseEntity<ApiResponse<Map<String, Object>>> evaluateOutcomes() {
        Map<String, Object> res = feedbackLoopService.evaluateSignalOutcomes(true);
        return ResponseEntity.ok(ApiResponse.success("Đã đánh giá kết quả dự báo 5 ngày (signal_outcomes)", res));
    }

    @PostMapping("/feedback/retrain")
    public ResponseEntity<ApiResponse<Map<String, Object>>> triggerRetrain() {
        Map<String, Object> res = feedbackLoopService.triggerWeeklyModelRetrain();
        return ResponseEntity.ok(ApiResponse.success(String.valueOf(res.get("message")), res));
    }
}
