import { API_PREFIX } from '@deskora/shared';
import express, { Router, type Express } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import { errorHandler, notFoundHandler } from './middlewares/errors';
import { createRateLimit } from './middlewares/rate-limit';
import { requestLogger } from './middlewares/request-logger';
import { securityMiddleware } from './middlewares/security';
import { healthRoutes, type ReadinessChecks } from './modules/health/health.routes';

export interface AppDependencies {
  env: Pick<Env, 'ALLOWED_ORIGINS'>;
  logger: Logger;
  redis: Redis;
  readinessChecks: ReadinessChecks;
}

/**
 * Builds the Express app without opening a port, so tests can use it directly.
 * The order of middleware matters: see docs/architecture.md.
 */
export function createApp({ env, logger, redis, readinessChecks }: AppDependencies): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestLogger(logger));
  app.use(securityMiddleware(env.ALLOWED_ORIGINS));

  const api = Router();
  // Health checks come before the rate limit, so monitoring is never blocked.
  api.use('/health', healthRoutes(readinessChecks));
  api.use(createRateLimit({ redis, logger, name: 'api', windowMs: 60_000, limit: 300 }));
  api.use(express.json({ limit: '100kb' }));

  app.use(API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
