import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Test files share one database, so they run one after another.
    fileParallelism: false,
    // Tests use their own database and Redis index, never the development data.
    env: {
      NODE_ENV: 'test',
      MONGODB_URI:
        process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/deskora_test?replicaSet=rs0',
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/1',
      ALLOWED_ORIGINS: 'http://localhost:5173',
      APP_URL: 'http://localhost:5173',
      JWT_STAFF_SECRET: 'test-secret-that-is-at-least-32-characters',
      JWT_PORTAL_SECRET: 'portal-test-secret-of-at-least-32-characters',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '1025',
      MAIL_FROM: 'Deskora <no-reply@deskora.test>',
    },
  },
});
