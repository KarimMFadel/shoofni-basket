import { defineConfig, devices } from '@playwright/test';

/** Two runs side by side need two ports. Each gets its own database. */
const site = `http://localhost:${process.env.E2E_PORT ?? '8091'}`;

export default defineConfig({
  testDir: 'e2e',
  outputDir: `tmp/results-${process.env.E2E_PORT ?? '8091'}`,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 1, // The journeys share one database, and each builds on the one before.
  maxFailures: 1,
  reporter: 'list',
  use: {
    actionTimeout: 8_000,
    baseURL: site,
    ...devices['Pixel 7'],
    channel: 'chrome', // The Chromium that comes with Playwright can't write H.264.
    contextOptions: { reducedMotion: 'reduce' }, // Colours are measured right after a change of mode.
    locale: 'ar-EG',
    timezoneId: 'Africa/Cairo',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: { command: 'e2e/server.sh', url: `${site}/healthz`, reuseExistingServer: false, timeout: 60_000 },
});
