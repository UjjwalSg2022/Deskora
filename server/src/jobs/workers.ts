import { Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Mailer } from '../config/mailer';
import { eraseExpired } from '../modules/attachments/attachment-records.service';
import { deliver, sendEmail } from '../modules/notifications/notification-delivery.service';
import { closeResolved, sweepSla } from '../modules/tickets/ticket-jobs.service';
import type { JobData, QueueName, Queues } from '../queues/queues';
import type { FileStorage } from '../storage/file-storage';
import { purgeTickets, purgeWorkspaces } from './purge';

const ENSURE_SCHEDULES_MS = 60_000;

type Handlers = { [N in QueueName]: (job: Job<JobData[N]>) => Promise<unknown> };

export interface WorkerDependencies {
  redis: Redis;
  logger: Logger;
  /** Sends at once. A failure makes the job run again. */
  mailer: Mailer;
  queues: Queues;
  appUrl: string;
  storage: FileStorage;
  ensureSchedulesMs?: number;
}

/** Does the work in the queues. It can run inside the API or in a process of its own. */
export async function startWorkers(
  dependencies: WorkerDependencies,
): Promise<{ close: () => Promise<void> }> {
  const { logger, mailer, queues, appUrl, storage } = dependencies;

  const handlers: Handlers = {
    events: ({ data }) => deliver(data, queues.sendNotification),
    email: ({ data }) =>
      data.kind === 'message'
        ? mailer.send(data.message)
        : sendEmail(data, { appUrl, send: (message) => mailer.send(message) }),
    sla: () =>
      sweepSla((error, ticket) =>
        logger.error({ err: error, ...ticket }, 'The SLA of a ticket could not be checked'),
      ),
    async maintenance({ name }) {
      if (name === 'auto-close') {
        await closeResolved((error, ticket) =>
          logger.error({ err: error, ...ticket }, 'A ticket could not be closed'),
        );
      } else if (name === 'purge') {
        await purgeTickets(logger);
        await purgeWorkspaces(logger, storage);
      } else if (name === 'clean-files') {
        await eraseExpired(storage, (error, attachmentId) =>
          logger.error({ err: error, attachmentId }, 'A file could not be deleted'),
        );
      }
    },
  };

  // A worker waits for as long as it takes when Redis is away, instead of failing.
  const redis = dependencies.redis.duplicate({
    enableOfflineQueue: true,
    maxRetriesPerRequest: null,
  });
  redis.on('error', (error: Error) => logger.debug({ err: error }, 'Redis error'));
  await redis.connect();

  const start = <N extends QueueName>(name: N, concurrency: number) => {
    const run = async (job: Job<JobData[N]>) => void (await handlers[name](job));
    const worker = new Worker<JobData[N]>(name, run, { connection: redis, concurrency });
    worker.on('error', (error) => logger.warn({ err: error, queue: name }, 'Worker error'));
    worker.on('failed', (job, error) => {
      // Never the data of the job: it can hold a one-time link.
      const { name: type, id, attemptsMade = 0, opts } = job ?? {};
      const isFinal = attemptsMade >= (opts?.attempts ?? 1);
      const details = { err: error, queue: name, job: type, id, attemptsMade };
      if (isFinal) logger.error(details, 'A job failed for good');
      else logger.warn(details, 'A job failed and will run again');
    });
    return worker;
  };
  // The scheduled jobs work through a list by themselves, so one at a time is enough.
  const workers = [start('events', 5), start('email', 5), start('sla', 1), start('maintenance', 1)];

  const ensure = (options?: { replace: boolean }) =>
    queues
      .ensureSchedules(options)
      .catch((error: unknown) => logger.warn({ err: error }, 'Schedules could not be checked'));
  await ensure({ replace: true });
  // Redis may be emptied at any time. Then the schedules come back by themselves.
  const every = dependencies.ensureSchedulesMs ?? ENSURE_SCHEDULES_MS;
  const timer = setInterval(() => void ensure(), every);

  logger.info('Background jobs are running');
  return {
    /** Waits for the jobs that are running now. The others stay in Redis. */
    async close() {
      clearInterval(timer);
      await Promise.all(workers.map((worker) => worker.close()));
      redis.disconnect();
    },
  };
}
