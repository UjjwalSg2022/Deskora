import { API_PREFIX } from '@deskora/shared';
import express, { Router, type Express } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import type { Mailer } from './config/mailer';
import { errorHandler, notFoundHandler } from './middlewares/errors';
import { createRateLimit } from './middlewares/rate-limit';
import { requestLogger } from './middlewares/request-logger';
import { securityMiddleware } from './middlewares/security';
import { authRoutes } from './modules/auth/auth.routes';
import { healthRoutes, type ReadinessChecks } from './modules/health/health.routes';
import type { Background } from './utils/background';

export interface AppDependencies {
  env: Pick<Env, 'NODE_ENV' | 'ALLOWED_ORIGINS' | 'APP_URL' | 'JWT_STAFF_SECRET'>;
  logger: Logger;
  redis: Redis;
  mailer: Mailer;
  background: Background;
  readinessChecks: ReadinessChecks;
}

/**
 * Builds the Express app without opening a port, so tests can use it directly.
 * The order of middleware matters: see docs/architecture.md.
 */
export function createApp(dependencies: AppDependencies): Express {
  const { env, logger, redis, readinessChecks } = dependencies;
  const app = express();
  app.disable('x-powered-by');

  app.use(requestLogger(logger));
  app.use(securityMiddleware(env.ALLOWED_ORIGINS));

  const api = Router();
  // Health checks come before the rate limit, so monitoring is never blocked.
  api.use('/health', healthRoutes(readinessChecks));
  // A flood guard per IP. It is high because a whole office can share one address.
  // Signed-in people also have their own limit of 300.
  api.use(createRateLimit({ redis, logger, name: 'api', windowMs: 60_000, limit: 1_000 }));
  api.use(express.json({ limit: '100kb' }));
  api.use('/auth', authRoutes(dependencies));

  app.use(API_PREFIX, api);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
