import { rateLimit } from 'express-rate-limit';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { AppError } from '../utils/app-error';

export interface RateLimitOptions {
  redis: Redis;
  logger: Logger;
  name: string;
  windowMs: number;
  limit: number;
}

/** Counts requests per IP in Redis, so all API processes share one count. */
export function createRateLimit({ redis, logger, name, windowMs, limit }: RateLimitOptions) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // A Redis outage must not take the whole API down with it.
    passOnStoreError: true,
    logger: {
      error: (error, message) => logger.error({ err: error }, message),
      warn: (error, message) => logger.warn({ err: error }, message),
    },
    store: new RedisStore({
      prefix: `rl:${name}:`,
      sendCommand: (command: string, ...args: string[]) =>
        redis.call(command, ...args) as Promise<RedisReply>,
    }),
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 'Too many requests. Please try again shortly.'));
    },
  });
}
