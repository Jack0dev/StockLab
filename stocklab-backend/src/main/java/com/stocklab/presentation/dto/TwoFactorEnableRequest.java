package com.stocklab.presentation.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class TwoFactorEnableRequest {
    @NotBlank(message = "Mã xác thực OTP không được để trống")
    private String otpCode;

    private String secret;
}
