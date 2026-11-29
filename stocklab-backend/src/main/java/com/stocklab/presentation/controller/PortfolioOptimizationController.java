package com.stocklab.presentation.controller;

import com.stocklab.presentation.dto.ApiResponse;
import com.stocklab.service.PortfolioOptimizationService;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.Map;

/**
 * [Phase 5: P5-03 / P5-04 / P5-08 / P5-09] PortfolioOptimizationController —
 * REST API cho Tối ưu hóa danh mục Markowitz (Mean-Variance) và A/B Testing Model (XGBoost vs LSTM vs RL).
 */
@RestController
@RequestMapping("/api/portfolio-optimize")
@RequiredArgsConstructor
public class PortfolioOptimizationController {

    private final PortfolioOptimizationService optimizationService;

    @GetMapping
    public ResponseEntity<ApiResponse<Map<String, Object>>> getOptimalPortfolio(
            @RequestParam(defaultValue = "MODERATE") String riskAppetite,
            @RequestParam(defaultValue = "100000000") BigDecimal capital) {
        Map<String, Object> result = optimizationService.optimizePortfolio(riskAppetite, capital);
        return ResponseEntity.ok(ApiResponse.success("Tối ưu hóa danh mục Markowitz thành công", result));
    }

    @GetMapping("/ab-testing")
    public ResponseEntity<ApiResponse<Map<String, Object>>> getAbTesting() {
        return ResponseEntity.ok(ApiResponse.success("Lấy dữ liệu A/B Testing thành công",
                optimizationService.getAbTestingComparison()));
    }

    @PostMapping("/ab-testing/select")
    public ResponseEntity<ApiResponse<Map<String, Object>>> selectChampionModel(@RequestBody SelectModelRequest req) {
        Map<String, Object> updated = optimizationService.selectChampionModel(req.getModelName());
        return ResponseEntity.ok(ApiResponse.success("Đã chuyển đổi Champion Model sang " + req.getModelName(), updated));
    }

    @Data
    public static class SelectModelRequest {
        private String modelName;
    }
}
