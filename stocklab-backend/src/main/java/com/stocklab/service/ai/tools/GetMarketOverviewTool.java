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

import java.util.List;

/**
 * [P3-19] Tool: get_market_overview
 * Tổng hợp toàn cảnh thị trường và tín hiệu AI của 20 mã cổ phiếu cho chatbot.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class GetMarketOverviewTool implements AITool {

    private final MLService mlService;
    private final ObjectMapper objectMapper;

    @Override
    public String getName() {
        return "get_market_overview";
    }

    @Override
    public String getDescription() {
        return "Lấy tổng quan thị trường chứng khoán hôm nay, bao gồm số lượng mã tăng/giảm, " +
               "thống kê tín hiệu AI (bao nhiêu mã báo MUA, BÁN, NẮM GIỮ) và danh sách các cổ phiếu có tín hiệu nổi bật nhất.";
    }

    @Override
    public JsonNode getParameterSchema() {
        ObjectNode schema = objectMapper.createObjectNode();
        schema.put("type", "OBJECT");
        schema.putObject("properties");
        return schema;
    }

    @Override
    public JsonNode execute(JsonNode args, UserContext context) {
        log.info("[Tool] get_market_overview: user={}", context != null ? context.getUsername() : "anonymous");
        List<SignalResponse> signals = mlService.getAllSignals();

        long buyCount = signals.stream().filter(s -> "BUY".equalsIgnoreCase(s.getSignal())).count();
        long sellCount = signals.stream().filter(s -> "SELL".equalsIgnoreCase(s.getSignal())).count();
        long holdCount = signals.stream().filter(s -> "HOLD".equalsIgnoreCase(s.getSignal())).count();

        ObjectNode result = objectMapper.createObjectNode();
        result.put("totalStocks", signals.size());
        result.put("buySignalsCount", buyCount);
        result.put("holdSignalsCount", holdCount);
        result.put("sellSignalsCount", sellCount);

        ArrayNode listNode = result.putArray("stocks");
        for (SignalResponse s : signals) {
            ObjectNode item = listNode.addObject();
            item.put("symbol", s.getSymbol());
            item.put("companyName", s.getCompanyName());
            item.put("currentPrice", s.getCurrentPrice() != null ? s.getCurrentPrice().doubleValue() : 0);
            item.put("changePercent", s.getChangePercent() != null ? s.getChangePercent() : 0);
            item.put("signal", s.getSignal());
            item.put("confidence", s.getConfidence() != null ? s.getConfidence() : 0.5);
        }

        return result;
    }

    @Override
    public int getTimeoutSeconds() {
        return 6;
    }

    @Override
    public int getCacheTtlSeconds() {
        return 60;
    }
}
