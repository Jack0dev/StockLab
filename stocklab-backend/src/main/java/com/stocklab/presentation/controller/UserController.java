package com.stocklab.presentation.controller;

import com.stocklab.presentation.dto.*;
import com.stocklab.service.UserService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @GetMapping("/profile")
    public ResponseEntity<ApiResponse<UserProfileResponse>> getProfile(Authentication authentication) {
        ApiResponse<UserProfileResponse> response = userService.getProfile(authentication.getName());
        return ResponseEntity.ok(response);
    }

    @PutMapping("/profile")
    public ResponseEntity<ApiResponse<String>> updateProfile(
            Authentication authentication,
            @RequestBody UpdateProfileRequest request
    ) {
        ApiResponse<String> response = userService.updateProfile(authentication.getName(), request);
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }

    @PostMapping("/change-password/request")
    public ResponseEntity<ApiResponse<String>> requestChangePassword(
            Authentication authentication,
            @Valid @RequestBody ChangePasswordRequest request
    ) {
        ApiResponse<String> response = userService.requestChangePassword(authentication.getName(), request);
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }

    @PostMapping("/change-password/verify")
    public ResponseEntity<ApiResponse<String>> verifyChangePassword(
            Authentication authentication,
            @Valid @RequestBody ChangePasswordVerifyRequest request
    ) {
        ApiResponse<String> response = userService.verifyChangePasswordOtp(authentication.getName(), request);
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }

    @PostMapping("/avatar")
    public ResponseEntity<ApiResponse<String>> uploadAvatar(
            Authentication authentication,
            @RequestBody java.util.Map<String, String> body
    ) {
        String avatarBase64 = body.get("avatarBase64");
        ApiResponse<String> response = userService.uploadAvatar(authentication.getName(), avatarBase64);
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }

    @PostMapping("/2fa/setup")
    public ResponseEntity<ApiResponse<TwoFactorSetupResponse>> setup2fa(Authentication authentication) {
        ApiResponse<TwoFactorSetupResponse> response = userService.setup2fa(authentication.getName());
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }

    @PostMapping("/2fa/enable")
    public ResponseEntity<ApiResponse<String>> enable2fa(
            Authentication authentication,
            @Valid @RequestBody TwoFactorEnableRequest request
    ) {
        ApiResponse<String> response = userService.enable2fa(authentication.getName(), request);
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }

    @PostMapping("/2fa/disable")
    public ResponseEntity<ApiResponse<String>> disable2fa(
            Authentication authentication,
            @RequestBody TwoFactorDisableRequest request
    ) {
        ApiResponse<String> response = userService.disable2fa(authentication.getName(), request);
        if (response.isSuccess()) {
            return ResponseEntity.ok(response);
        }
        return ResponseEntity.badRequest().body(response);
    }
}

