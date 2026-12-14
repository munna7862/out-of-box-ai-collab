import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './browser-tests',
  testMatch: '**/*.spec.mjs',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    headless: true,
    trace: 'off', screenshot: 'off', video: 'off',
    acceptDownloads: true,
    ...(process.env.UNASKED_CHROMIUM ? { launchOptions: { executablePath: process.env.UNASKED_CHROMIUM } } : {}),
  },
});
