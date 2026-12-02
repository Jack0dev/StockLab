import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.DEMO_BASE_URL || 'http://localhost:5173',
    viewport: { width: 1280, height: 720 },
    video: {
      mode: 'on',
      size: { width: 1280, height: 720 },
    },
    screenshot: 'off',
    launchOptions: {
      slowMo: 500,
    },
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
});
