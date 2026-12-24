import { Redis } from 'ioredis';
import type { Logger } from 'pino';

/** Connects once at startup. Later drops are retried in the background, forever. */
export async function connectRedis(url: string, logger: Logger): Promise<Redis> {
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 10_000,
    // Fail commands at once while Redis is down, so requests never hang on it.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
  });

  let available = false;
  redis.on('ready', () => {
    available = true;
    logger.info('Redis connected');
  });
  redis.on('close', () => {
    if (available) logger.warn('Redis disconnected, retrying');
    available = false;
  });
  redis.on('error', (error: Error) => logger.debug({ err: error }, 'Redis error'));

  try {
    await redis.connect();
  } catch (error) {
    redis.disconnect();
    throw new Error('Could not connect to Redis', { cause: error });
  }
  return redis;
}
