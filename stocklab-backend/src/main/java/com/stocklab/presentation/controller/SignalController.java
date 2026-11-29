package com.stocklab.presentation.controller;

import com.stocklab.presentation.dto.ApiResponse;
import com.stocklab.presentation.dto.SignalResponse;
import com.stocklab.service.MLService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * [P3-12 / P3-13] SignalController — REST API cung cấp tín hiệu AI/ML cho cổ phiếu.
 * - GET /api/signals          -> Batch toàn bộ danh sách cổ phiếu
 * - GET /api/signals/{ticker} -> Tín hiệu chi tiết của 1 mã cổ phiếu
 */
@RestController
@RequestMapping("/api/signals")
@RequiredArgsConstructor
public class SignalController {

    private final MLService mlService;

    @GetMapping
    public ResponseEntity<ApiResponse<List<SignalResponse>>> getAllSignals() {
        List<SignalResponse> signals = mlService.getAllSignals();
        return ResponseEntity.ok(ApiResponse.success("Lấy danh sách tín hiệu AI thành công", signals));
    }

    @GetMapping("/{ticker}")
    public ResponseEntity<ApiResponse<SignalResponse>> getSignalByTicker(@PathVariable String ticker) {
        SignalResponse signal = mlService.getSignalByTicker(ticker);
        return ResponseEntity.ok(ApiResponse.success("Lấy tín hiệu AI thành công", signal));
    }
}
