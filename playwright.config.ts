import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const baseURL = new URL(process.env.APP_ORIGIN ?? 'http://127.0.0.1:3061')
  .origin;
const fixtureIp =
  'fd00:' +
  randomBytes(14)
    .toString('hex')
    .replace(/(.{4})(?=.)/g, '$1:');

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  reporter: 'line',
  use: {
    baseURL,
    headless: true,
    colorScheme: process.env.T007_COLOR_SCHEME === 'dark' ? 'dark' : 'light',
    trace: 'retain-on-failure',
    extraHTTPHeaders: { 'x-roznama-client-ip': fixtureIp },
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'iphone-webkit',
      use: {
        ...devices['iPhone 15'],
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command: 'node tests/fixtures/onboarding/start-e2e.mjs',
    url: baseURL + '/api/health',
    reuseExistingServer: false,
    timeout: 30000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
