import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { apiEnv, API_URL, WEB_PORT, WEB_URL } from './support/env';

const webDir = join(__dirname, '..', 'web');
if (!existsSync(join(webDir, 'dist', 'index.html'))) {
  throw new Error('apps/web/dist is missing: run "pnpm build" first.');
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    locale: 'en-US',
    colorScheme: 'light',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
  // Never reuse a server that is already listening: it could be a dev server with other data.
  webServer: [
    {
      command: 'node scripts/start-api.mjs',
      url: `${API_URL}/api/v1/health`,
      env: apiEnv,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `node node_modules/vite/bin/vite.js preview --port ${WEB_PORT} --strictPort`,
      cwd: webDir,
      url: WEB_URL,
      env: { VITE_DEV_API_TARGET: API_URL },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
