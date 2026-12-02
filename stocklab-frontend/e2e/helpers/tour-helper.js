import fs from 'node:fs';
import path from 'node:path';

const OUTPUT_ROOT = path.resolve(process.cwd(), 'demo-output');
const SCREENSHOTS_DIR = path.join(OUTPUT_ROOT, 'screenshots');
const VIDEOS_DIR = path.join(OUTPUT_ROOT, 'videos');

export function ensureOutputDirs() {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  fs.mkdirSync(VIDEOS_DIR, { recursive: true });
}

/**
 * Dismiss onboarding TourOverlay if visible.
 */
export async function dismissTourOverlay(page) {
  const closeBtn = page.locator('.tour-close-btn');
  try {
    if (await closeBtn.isVisible({ timeout: 800 })) {
      await closeBtn.click();
      await page.waitForTimeout(300);
    }
  } catch {
    // Overlay not present
  }
}

/**
 * Wait briefly for network and charts/WebSocket UI to settle.
 */
export async function waitStable(page, extraMs = 800) {
  try {
    await page.waitForLoadState('networkidle', { timeout: 3000 });
  } catch {
    // WebSocket/SSE keeps connections open; ignore networkidle timeout
  }
  await dismissTourOverlay(page);
  await page.waitForTimeout(extraMs);
}

/**
 * Capture a numbered PNG screenshot into demo-output/screenshots/.
 */
export async function snap(page, filename) {
  ensureOutputDirs();
  await dismissTourOverlay(page);
  const safeName = filename.endsWith('.png') ? filename : `${filename}.png`;
  const target = path.join(SCREENSHOTS_DIR, safeName);
  await page.screenshot({ path: target, fullPage: false });
}

/**
 * Navigate to a route, wait until stable, and capture screenshot.
 */
export async function visitAndSnap(page, routePath, screenshotName, extraMs = 900) {
  await page.goto(routePath);
  await waitStable(page, extraMs);
  await snap(page, screenshotName);
}

/**
 * Save recorded Playwright video to demo-output/videos/<targetName>.webm.
 */
export async function exportVideo(page, targetName) {
  ensureOutputDirs();
  const video = page.video();
  if (!video) return;
  await page.close();
  const srcPath = await video.path();
  const safeName = targetName.endsWith('.webm') ? targetName : `${targetName}.webm`;
  const destPath = path.join(VIDEOS_DIR, safeName);
  fs.copyFileSync(srcPath, destPath);
}
