package com.stocklab.service.ai.tools;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.stocklab.presentation.dto.SignalResponse;
import com.stocklab.service.MLService;
import com.stocklab.service.ai.AITool;
import com.stocklab.service.ai.UserContext;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.Map;

/**
 * [P3-19] Tool: get_stock_signal
 * Cung cấp tín hiệu dự báo AI/ML (BUY/SELL/HOLD), xác suất và lý do kỹ thuật cho Gemini & Local AI.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class GetStockSignalTool implements AITool {

    private final MLService mlService;
    private final ObjectMapper objectMapper;

    @Override
    public String getName() {
        return "get_stock_signal";
    }

    @Override
    public String getDescription() {
        return "Lấy tín hiệu dự báo AI/ML (Machine Learning) cho một mã cổ phiếu cụ thể. " +
               "Trả về khuyến nghị BUY (Mua), SELL (Bán) hoặc HOLD (Nắm giữ), độ tự tin (confidence), " +
               "phân bổ xác suất và các lý do phân tích kỹ thuật (RSI, MACD, SMA, Khối lượng).";
    }

    @Override
    public JsonNode getParameterSchema() {
        ObjectNode schema = objectMapper.createObjectNode();
        schema.put("type", "OBJECT");

        ObjectNode properties = schema.putObject("properties");
        ObjectNode ticker = properties.putObject("ticker");
        ticker.put("type", "STRING");
        ticker.put("description", "Mã cổ phiếu Việt Nam, ví dụ: VCB, FPT, VNM, HPG, TCB");

        schema.putArray("required").add("ticker");
        return schema;
    }

    @Override
    public JsonNode execute(JsonNode args, UserContext context) {
        String ticker = args.has("ticker") ? args.get("ticker").asText().toUpperCase().trim() : "VCB";
        log.info("[Tool] get_stock_signal: ticker={}, user={}", ticker, context != null ? context.getUsername() : "anonymous");

        SignalResponse sig = mlService.getSignalByTicker(ticker);
        ObjectNode result = objectMapper.createObjectNode();
        result.put("symbol", sig.getSymbol());
        result.put("companyName", sig.getCompanyName() != null ? sig.getCompanyName() : sig.getSymbol());
        result.put("signal", sig.getSignal());
        result.put("confidence", sig.getConfidence() != null ? sig.getConfidence() : 0.5);
        result.put("currentPrice", sig.getCurrentPrice() != null ? sig.getCurrentPrice().doubleValue() : 0);
        result.put("changePercent", sig.getChangePercent() != null ? sig.getChangePercent() : 0);
        result.put("modelVersion", sig.getModelVersion());
        result.put("tradingDate", sig.getTradingDate());

        if (sig.getProbabilities() != null) {
            ObjectNode probsNode = result.putObject("probabilities");
            for (Map.Entry<String, Double> entry : sig.getProbabilities().entrySet()) {
                probsNode.put(entry.getKey(), entry.getValue());
            }
        }

        if (sig.getReasons() != null) {
            ArrayNode reasonsArr = result.putArray("reasons");
            sig.getReasons().forEach(reasonsArr::add);
        }

        return result;
    }

    @Override
    public int getTimeoutSeconds() {
        return 5;
    }

    @Override
    public int getCacheTtlSeconds() {
        return 60;
    }
}
