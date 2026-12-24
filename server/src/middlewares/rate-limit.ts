import type { Request, RequestHandler } from 'express';
import {
  ipKeyGenerator,
  MemoryStore,
  rateLimit,
  type ClientRateLimitInfo,
  type Options,
  type Store,
} from 'express-rate-limit';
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
  /** Who is being counted. Defaults to the IP address. */
  keyBy?: (req: Request) => string;
  /** Counts only responses with status 400 or higher. */
  failuresOnly?: boolean;
  /**
   * What happens while Redis is down: `allow` lets requests through, `memory` counts
   * inside this process. Password routes use `memory`, so an outage never opens them
   * to unlimited guessing.
   */
  whenRedisIsDown?: 'allow' | 'memory';
}

/** IPv6 users own a whole block of addresses, so they are counted per block. */
export const clientIp = (req: Request) => ipKeyGenerator(req.ip ?? 'unknown');

/** Uses Redis, and counts in this process for as long as Redis fails. */
class RedisOrMemoryStore implements Store {
  private readonly memory = new MemoryStore();
  readonly prefix: string;

  constructor(
    private readonly redisStore: RedisStore,
    private readonly logger: Logger,
  ) {
    this.prefix = redisStore.prefix;
  }

  async init(options: Options): Promise<void> {
    this.memory.init(options);
    await this.redisStore.init(options);
  }

  increment(key: string): Promise<ClientRateLimitInfo> {
    return this.tryRedis((store) => store.increment(key));
  }

  decrement(key: string): Promise<void> {
    return this.tryRedis((store) => store.decrement(key));
  }

  resetKey(key: string): Promise<void> {
    return this.tryRedis((store) => store.resetKey(key));
  }

  private async tryRedis<T>(action: (store: RedisStore | MemoryStore) => Promise<T>): Promise<T> {
    try {
      return await action(this.redisStore);
    } catch (error) {
      this.logger.warn({ err: error }, 'Redis is unavailable, counting this limit in memory');
      return action(this.memory);
    }
  }
}

export interface RateLimitHandler extends RequestHandler {
  resetKey: (key: string) => void;
}

/** Counts requests in Redis, so all API processes share one count. */
export function createRateLimit({
  redis,
  logger,
  name,
  windowMs,
  limit,
  keyBy = clientIp,
  failuresOnly = false,
  whenRedisIsDown = 'allow',
}: RateLimitOptions): RateLimitHandler {
  const redisStore = new RedisStore({
    prefix: `rl:${name}:`,
    sendCommand: (command: string, ...args: string[]) =>
      redis.call(command, ...args) as Promise<RedisReply>,
  });

  return rateLimit({
    windowMs,
    limit,
    keyGenerator: keyBy,
    skipSuccessfulRequests: failuresOnly,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    passOnStoreError: whenRedisIsDown === 'allow',
    logger: {
      error: (error, message) => logger.error({ err: error }, message),
      warn: (error, message) => logger.warn({ err: error }, message),
    },
    store: whenRedisIsDown === 'memory' ? new RedisOrMemoryStore(redisStore, logger) : redisStore,
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 'Too many requests. Please try again shortly.'));
    },
  });
}
