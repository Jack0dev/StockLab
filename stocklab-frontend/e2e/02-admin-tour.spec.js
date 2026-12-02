import { test, expect } from '@playwright/test';
import {
  snap,
  waitStable,
  visitAndSnap,
  exportVideo,
} from './helpers/tour-helper.js';
import { generateTOTP } from './helpers/totp.js';

const ADMIN_USERNAME = process.env.DEMO_ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.DEMO_ADMIN_PASSWORD || 'Admin@123';
const ADMIN_TOTP_SECRET =
  process.env.DEMO_ADMIN_TOTP_SECRET || 'CFJRTQYPKCVOHBQOTXTFHI7UC455AMM4';

test('Admin Demo Tour — Toàn bộ luồng Quản trị', async ({ page }) => {
  // 1. Admin Login (+ 2FA TOTP if enabled)
  await page.goto('/login');
  await waitStable(page, 600);

  await page.fill('#username', ADMIN_USERNAME);
  await page.fill('#password', ADMIN_PASSWORD);
  await page.click('button[type="submit"]');

  // Handle 2FA OTP step if prompted
  const otpInput = page.locator('#otpCode');
  try {
    if (await otpInput.isVisible({ timeout: 4000 })) {
      await snap(page, '19-admin-2fa');
      const code = generateTOTP(ADMIN_TOTP_SECRET);
      await otpInput.fill(code);
      await page.click('button[type="submit"]');
    }
  } catch {
    // 2FA not prompted
  }

  await page.waitForURL(/\/admin/, { timeout: 10_000 });
  await waitStable(page, 1000);

  // 2. Tour all Admin management pages
  await visitAndSnap(page, '/admin/dashboard', '20-admin-dashboard', 1200);
  await visitAndSnap(page, '/admin/stocks', '21-admin-stocks', 900);
  await visitAndSnap(page, '/admin/users', '22-admin-users', 900);
  await visitAndSnap(page, '/admin/orders', '23-admin-orders', 900);
  await visitAndSnap(page, '/admin/news', '24-admin-news', 900);
  await visitAndSnap(page, '/admin/bot-activity', '25-admin-bot-activity', 1000);
  await visitAndSnap(page, '/admin/platform-token', '26-admin-platform-token', 900);

  expect(page.url()).toContain('/admin/platform-token');

  await exportVideo(page, 'admin-tour.webm');
});
