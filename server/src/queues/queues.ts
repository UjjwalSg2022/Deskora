import { Queue, type JobsOptions } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { EmailMessage } from '../config/mailer';
import type { WantedNotification } from '../events/domain-events';
import type { EmailRequest } from '../modules/notifications/notification-delivery.service';

/**
 * Jobs carry IDs and never the text of a message. The one exception is an email with a
 * one-time link, which must be sent as it is. That job is deleted as soon as it has ended.
 */
export interface JobData {
  events: WantedNotification;
  email:
    | { kind: 'message'; message: EmailMessage }
    | { kind: 'notification'; organizationId: string; notificationId: string };
  sla: object;
  maintenance: object;
}
export type QueueName = keyof JobData;

const MINUTE_MS = 60_000;
const DAY_SECONDS = 24 * 60 * 60;

/** Together the five attempts take about eight minutes. */
const RETRY = { attempts: 5, backoff: { type: 'exponential', delay: 30_000 } } as const;
const KEEP_FAILED = { removeOnComplete: true, removeOnFail: { age: 14 * DAY_SECONDS } } as const;

/** What happens by itself, and how often. */
export const SCHEDULES = [
  { queue: 'sla', name: 'sweep', repeat: { every: MINUTE_MS } },
  { queue: 'maintenance', name: 'auto-close', repeat: { every: 15 * MINUTE_MS } },
  // Files that were uploaded and never sent.
  { queue: 'maintenance', name: 'clean-files', repeat: { every: 60 * MINUTE_MS } },
  // At night in most places where Deskora is used, and never twice a day.
  { queue: 'maintenance', name: 'purge', repeat: { pattern: '30 21 * * *', tz: 'UTC' } },
] as const;

/** BullMQ uses ":" in its own keys and refuses it in an ID. */
const jobIdOf = (key: string) => key.replaceAll(':', '-');

export type Queues = ReturnType<typeof createQueues>;

/**
 * Puts work in the queues. Uses the connection of the caller, which fails at once while Redis
 * is down. So the caller can choose another way, and no request waits for a queue.
 */
export function createQueues({ redis, logger }: { redis: Redis; logger: Logger }) {
  const open = <N extends QueueName>(name: N) => {
    const queue = new Queue<JobData[N], void, string>(name, { connection: redis });
    queue.on('error', (error) => logger.debug({ err: error, queue: name }, 'Queue error'));
    return queue;
  };
  const queues = {
    events: open('events'),
    email: open('email'),
    sla: open('sla'),
    maintenance: open('maintenance'),
  };

  function requireRedis(): void {
    if (redis.status !== 'ready') throw new Error('The queues are not available');
  }

  async function addEmail(name: string, data: JobData['email'], options: JobsOptions) {
    requireRedis();
    await queues.email.add(name, data, { ...RETRY, ...KEEP_FAILED, ...options });
  }

  return {
    async notify(event: WantedNotification): Promise<void> {
      requireRedis();
      const jobId = jobIdOf(event.key);
      await queues.events.add('notify', event, { ...RETRY, ...KEEP_FAILED, jobId });
    },

    /** These can hold a one-time link, so nothing stays in Redis, also after a failure. */
    sendMessage: (message: EmailMessage) =>
      addEmail('message', { kind: 'message', message }, { removeOnFail: true }),

    sendNotification: ({ organizationId, notificationId, delayMs }: EmailRequest) =>
      addEmail(
        'notification',
        { kind: 'notification', organizationId, notificationId },
        { jobId: notificationId, delay: delayMs },
      ),

    /**
     * Schedules live in Redis. This puts back the ones that are missing, and with `replace`
     * also those that a new version of Deskora may have changed.
     */
    async ensureSchedules({ replace = false } = {}): Promise<void> {
      requireRedis();
      for (const { queue, name, repeat } of SCHEDULES) {
        if (!replace && (await queues[queue].getJobScheduler(name))) continue;
        await queues[queue].upsertJobScheduler(name, repeat, { name, data: {}, opts: KEEP_FAILED });
        if (!replace) logger.warn({ job: name }, 'A schedule was missing and was put back');
      }
    },

    async close(): Promise<void> {
      await Promise.all(Object.values(queues).map((queue) => queue.close()));
    },
  };
}
