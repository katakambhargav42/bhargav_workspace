import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PLAYWRIGHT_PORT || 3000);
const baseURL = `http://localhost:${PORT}`;
const systemChromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const useSystemChrome = process.platform === 'win32' && fs.existsSync(systemChromePath);

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    ...(useSystemChrome ? { channel: 'chrome' } : {}),
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-tablet',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 820, height: 1180 },
      },
    },
    {
      name: 'chromium-mobile',
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: {
    command: process.env.PLAYWRIGHT_USE_START
      ? `pnpm start -p ${PORT}`
      : `pnpm dev -p ${PORT}`,
    url: `${baseURL}/login`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      APP_URL: baseURL,
      NEXTAUTH_URL: baseURL,
      AUTH_SECRET: 'playwright-e2e-only-test-secret-minimum-32-chars',
      NEXTAUTH_SECRET: 'playwright-e2e-only-test-secret-minimum-32-chars',
      ADMIN_EMAIL: 'bhargav.test@example.com',
      AUTH_GOOGLE_ID: 'playwright-mock-google-client-id',
      AUTH_GOOGLE_SECRET: 'playwright-mock-google-client-secret',
      ALLOW_LOCAL_SQLITE: 'true',
      LOCAL_SQLITE_PATH: './data/playwright-e2e.db',
      ENABLE_TEST_AUTH_HARNESS: 'true',
      GITHUB_APP_ID: '123456',
      GITHUB_APP_INSTALLATION_ID: '654321',
      GITHUB_APP_PRIVATE_KEY_BASE64: 'cGxheXdyaWdodC10ZXN0LWtleS1ub3QtcmVhbA==',
      NODE_ENV: 'test',
    },
  },
});
