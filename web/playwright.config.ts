import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  use: {
    baseURL: 'http://localhost:3100',
    headless: true,
    channel: process.platform === 'win32' && !process.env.CI ? 'chrome' : undefined,
  },
  webServer: {
    command: 'npx next dev -p 3100',
    port: 3100,
    reuseExistingServer: false,
    env: {
      APP_PASSWORD: 'test-password',
      AUTH_SECRET: 'test-auth-secret-32-chars-minimum!',
      PANTHEON_ARCHIVE_DIR: path.join(os.tmpdir(), `pantheon-e2e-archive-${Date.now()}`),
      NODE_ENV: 'development',
    },
  },
});
