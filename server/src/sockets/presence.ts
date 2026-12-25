import type { Redis } from 'ioredis';
import type { Logger } from 'pino';

/** Renewed three times within its life, so one missed renewal does no harm. */
const LIFETIME_SECONDS = 60;
export const RENEW_EVERY_MS = 20_000;

export interface OnlineMember {
  organizationId: string;
  membershipId: string;
}

export type PresenceStore = ReturnType<typeof createPresenceStore>;

const keyOf = ({ organizationId, membershipId }: OnlineMember) =>
  `presence:${organizationId}:${membershipId}`;

/**
 * Who is online. The keys end by themselves, so nobody stays online after a crash. If Redis
 * is down everyone looks offline, and nothing else fails.
 */
export function createPresenceStore({ redis, logger }: { redis: Redis; logger: Logger }) {
  async function tryRedis<T>(work: () => Promise<T>, otherwise: T): Promise<T> {
    try {
      return await work();
    } catch (error) {
      logger.warn({ err: error }, 'Presence is not available');
      return otherwise;
    }
  }

  return {
    /** Also renews. */
    setOnline: (members: OnlineMember[]) =>
      tryRedis(async () => {
        await Promise.all(
          members.map((member) => redis.set(keyOf(member), '1', 'EX', LIFETIME_SECONDS)),
        );
      }, undefined),

    setOffline: (member: OnlineMember) =>
      tryRedis(async () => void (await redis.del(keyOf(member))), undefined),

    findOnline: (organizationId: string, membershipIds: string[]): Promise<Set<string>> =>
      tryRedis(async () => {
        if (membershipIds.length === 0) return new Set<string>();
        const values = await redis.mget(
          membershipIds.map((membershipId) => keyOf({ organizationId, membershipId })),
        );
        return new Set(membershipIds.filter((_id, index) => values[index] !== null));
      }, new Set<string>()),
  };
}
