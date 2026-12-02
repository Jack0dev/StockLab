import { test, expect } from '@playwright/test';
import {
  snap,
  waitStable,
  visitAndSnap,
  exportVideo,
  dismissTourOverlay,
} from './helpers/tour-helper.js';

const USER_USERNAME = process.env.DEMO_USER_USERNAME || 'user1';
const USER_PASSWORD = process.env.DEMO_USER_PASSWORD || 'user123';

test('User Demo Tour — Toàn bộ luồng Nhà đầu tư', async ({ page }) => {
  // 1. Login Page
  await page.goto('/login');
  await waitStable(page, 600);
  await snap(page, '01-user-login');

  await page.fill('#username', USER_USERNAME);
  await page.fill('#password', USER_PASSWORD);
  await page.click('button[type="submit"]');

  // Wait for redirect to /stocks or handle fallback registration
  try {
    await page.waitForURL(/\/stocks/, { timeout: 8000 });
  } catch {
    // Fallback: register a demo trader if seeded user1 is unavailable
    await page.goto('/register');
    await waitStable(page, 500);
    const demoName = `demo_${Date.now().toString().slice(-5)}`;
    const usernameInput = page.locator('input[name="username"]');
    if (await usernameInput.isVisible()) {
      await usernameInput.fill(demoName);
      await page.fill('input[name="email"]', `${demoName}@stocklab.vn`);
      await page.fill('input[name="fullName"]', 'Demo Trader');
      await page.fill('input[name="password"]', 'Demo@12345');
      const confirmPwd = page.locator('input[name="confirmPassword"]');
      if (await confirmPwd.isVisible()) {
        await confirmPwd.fill('Demo@12345');
      }
      await page.click('button[type="submit"]');
      await page.waitForURL(/\/(stocks|login)/, { timeout: 8000 }).catch(() => {});
    }
  }

  // 2. Price Board (/stocks) & Stock Detail (/stocks/:ticker)
  await waitStable(page, 1000);
  await snap(page, '02-user-stock-board');

  await visitAndSnap(page, '/stocks/VNM', '03-user-stock-detail', 1200);

  // 3. Trading & Orders
  await page.goto('/trading');
  await waitStable(page, 1000);
  try {
    const qtyInput = page.locator('input[name="quantity"], input[placeholder*="Khối lượng"]').first();
    if (await qtyInput.isVisible({ timeout: 1500 })) {
      await qtyInput.fill('100');
      await page.waitForTimeout(400);
    }
    const submitOrderBtn = page.locator('button[type="submit"]').first();
    if (await submitOrderBtn.isVisible({ timeout: 1000 })) {
      await submitOrderBtn.click();
      await page.waitForTimeout(1000);
    }
  } catch {
    // Continue tour even if order form selectors or balance differ
  }
  await snap(page, '04-user-trading');

  await page.goto('/order-book');
  await waitStable(page, 600);
  const obInput = page.locator('.ob-search-input');
  await obInput.fill('VCB');
  await page.waitForTimeout(600);
  await obInput.press('Enter');
  await page.locator('.ob-content').waitFor({ state: 'visible', timeout: 8000 });
  await waitStable(page, 800);
  await snap(page, '05-user-order-book');
  await visitAndSnap(page, '/orders', '06-user-order-history', 900);
  await visitAndSnap(page, '/conditional-order', '07-user-conditional-order', 900);
  await visitAndSnap(page, '/paper-trading', '08-user-paper-trading', 900);

  // 4. Watchlist, Portfolio & Finance
  await visitAndSnap(page, '/watchlist', '09-user-watchlist', 900);
  await visitAndSnap(page, '/portfolio', '10-user-portfolio', 1000);
  await visitAndSnap(page, '/portfolio-optimize', '11-user-portfolio-optimize', 1000);
  await visitAndSnap(page, '/wallet', '12-user-wallet', 900);
  await visitAndSnap(page, '/transactions', '13-user-transactions', 900);
  await visitAndSnap(page, '/reports', '14-user-reports', 900);

  // 5. ML Signals, News, AI Chat Widget & Profile
  await visitAndSnap(page, '/signals', '15-user-ml-signals', 1200);
  await visitAndSnap(page, '/news', '16-user-news', 900);

  // Open floating AI Chat Widget and send a quick prompt (graceful fallback)
  try {
    const chatToggle = page.locator('.ai-chat-bubble, .ai-bubble-btn, [aria-label*="AI"], button:has-text("AI")').last();
    if (await chatToggle.isVisible({ timeout: 2000 })) {
      await chatToggle.click();
      await page.waitForTimeout(500);
      const chatInput = page.locator('.ai-chat-panel textarea, .ai-chat-widget textarea').first();
      if (await chatInput.isVisible({ timeout: 1500 })) {
        await chatInput.fill('VCB tín hiệu gì hôm nay?');
        await chatInput.press('Enter');
        await page.waitForTimeout(5000);
      }
      await snap(page, '17-user-ai-chat');
      const closeChat = page.locator('.ai-chat-panel button[title*="Đóng"], .ai-close-btn').first();
      if (await closeChat.isVisible({ timeout: 800 })) {
        await closeChat.click();
      }
    }
  } catch {
    await snap(page, '17-user-ai-chat');
  }

  await visitAndSnap(page, '/profile', '18-user-profile', 900);
  await dismissTourOverlay(page);
  expect(page.url()).toContain('/profile');

  await exportVideo(page, 'user-tour.webm');
});
