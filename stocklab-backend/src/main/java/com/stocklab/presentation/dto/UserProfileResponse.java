package com.stocklab.presentation.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Data
@Builder
@AllArgsConstructor
public class UserProfileResponse {
    private Long id;
    private String username;
    private String email;
    private String fullName;
    private String phone;
    private String role;
    private BigDecimal balance;
    private BigDecimal lockedBalance;
    private BigDecimal availableBalance;
    private BigDecimal stockValue;
    private BigDecimal totalAssets;
    private boolean isActive;

    @JsonProperty("is2faEnabled")
    private boolean is2faEnabled;

    private String avatarUrl;
    private LocalDateTime createdAt;
}
