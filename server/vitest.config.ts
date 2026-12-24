import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Tests use their own database and Redis index, never the development data.
    env: {
      NODE_ENV: 'test',
      MONGODB_URI:
        process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/deskora_test?replicaSet=rs0',
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/1',
      ALLOWED_ORIGINS: 'http://localhost:5173',
    },
  },
});
