import { defineConfig, devices } from '@playwright/test';
import { API_PORT, APP_PORT, APP_URL, MONGODB_URI, REDIS_URL } from './support/settings';

const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  workers: 2,
  forbidOnly: isCi,
  reporter: isCi ? [['list'], ['github']] : 'list',
  use: { baseURL: APP_URL, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: [
    {
      command: 'pnpm --filter @deskora/server exec tsx src/server.ts',
      url: `http://localhost:${API_PORT}/api/v1/health/ready`,
      env: {
        NODE_ENV: 'development',
        PORT: String(API_PORT),
        LOG_LEVEL: 'warn',
        ALLOWED_ORIGINS: APP_URL,
        APP_URL,
        MONGODB_URI,
        REDIS_URL,
        JWT_STAFF_SECRET: 'e2e-only-secret-that-is-long-enough',
        JWT_PORTAL_SECRET: 'e2e-only-portal-secret-that-is-long-enough',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1025',
        FILES_DIR: '.files-e2e',
        MAIL_FROM: 'Deskora <no-reply@deskora.test>',
      },
    },
    {
      // The built client, as visitors get it.
      command:
        'pnpm --filter @deskora/client exec vite build --outDir dist-e2e && ' +
        `pnpm --filter @deskora/client exec vite preview --outDir dist-e2e --port ${APP_PORT} --strictPort`,
      url: APP_URL,
      env: { API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
