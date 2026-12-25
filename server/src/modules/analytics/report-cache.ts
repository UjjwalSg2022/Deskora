import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

const LIFETIME_SECONDS = 60;

export type ReportCache = ReturnType<typeof createReportCache>;

/**
 * Keeps a finished report for a minute, because one report reads thousands of tickets. The
 * organization is always part of the key. If Redis is down, every report is counted again.
 */
export function createReportCache({ redis, logger }: { redis: Redis; logger: Logger }) {
  const warn = (error: unknown) => logger.warn({ err: error }, 'The report cache is not available');

  return async function cached<T>(
    organizationId: string,
    /** Everything that changes the answer, such as the name of the report and the period. */
    parts: unknown[],
    count: () => Promise<T>,
  ): Promise<T> {
    const key = `report:${organizationId}:${JSON.stringify(parts)}`;
    const saved = await redis.get(key).catch(warn);
    if (saved) return JSON.parse(saved) as T;
    const report = await count();
    await redis.set(key, JSON.stringify(report), 'EX', LIFETIME_SECONDS).catch(warn);
    return report;
  };
}
