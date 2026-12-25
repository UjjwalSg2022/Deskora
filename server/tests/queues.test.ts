import type { Redis } from 'ioredis';
import { pino } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailMessage, Mailer } from '../src/config/mailer';
import { connectRedis } from '../src/config/redis';
import { publish, subscribe, type TicketChanged } from '../src/events/domain-events';
import { receiveFromWorker, sendToApi } from '../src/events/relay';
import { takeInNotifications } from '../src/jobs/notification-intake';
import { startWorkers } from '../src/jobs/workers';
import { createQueuedMailer } from '../src/queues/queued-mailer';
import { createQueues, SCHEDULES, type Queues } from '../src/queues/queues';
import { dataOf, env, NO_ID, useHarness, type Person, type World } from './support/harness';
import { ticketHelpers } from './support/tickets';

/** Real queues in a real Redis, with a mail server that can be switched off. */
const t = useHarness();
const h = ticketHelpers(t);

let redis: Redis;
let queues: Queues;
let sent: EmailMessage[];
let mailServerIsUp: boolean;
let direct: Mailer;
let cleanUp: (() => unknown)[] = [];

beforeEach(async () => {
  const { logger } = t.dependencies();
  redis = await connectRedis(env.REDIS_URL, logger);
  queues = createQueues({ redis, logger });
  sent = [];
  mailServerIsUp = true;
  direct = {
    send: (message) =>
      mailServerIsUp ? Promise.resolve(void sent.push(message)) : Promise.reject(new Error('Down')),
  };
  cleanUp = [() => queues.close(), () => redis.disconnect()];
});
afterEach(async () => {
  for (const step of cleanUp) await step();
});

const message: EmailMessage = {
  to: 'person@example.com',
  subject: 'Confirm your email',
  text: 'https://app.test/verify-email#token=secret-token',
  html: '',
};

async function work(options: { ensureSchedulesMs?: number; logger?: pino.Logger } = {}) {
  const { logger, storage } = t.dependencies();
  const shared = { redis, logger, storage, mailer: direct, queues, appUrl: env.APP_URL };
  const workers = await startWorkers({ ...shared, ...options });
  cleanUp.unshift(() => workers.close());
  return workers;
}
const listen = () => {
  const { logger, background } = t.dependencies();
  cleanUp.unshift(takeInNotifications({ queues, background, direct, appUrl: env.APP_URL, logger }));
};
/** Everything that Redis holds, as text. */
async function dump(): Promise<string> {
  const parts: unknown[] = [];
  for (const key of await redis.keys('*')) {
    if ((await redis.type(key)) === 'hash') parts.push(key, await redis.hgetall(key));
  }
  return JSON.stringify(parts);
}
const schedules = async () =>
  (await redis.zcard('bull:sla:repeat')) + (await redis.zcard('bull:maintenance:repeat'));

describe('emails', () => {
  it('go through the queue, and leave nothing behind', async () => {
    const mailer = createQueuedMailer({ queues, direct, logger: t.dependencies().logger });
    await mailer.send(message);
    expect(sent).toEqual([]);
    expect(await dump()).toContain('secret-token');
    await work();
    await expect.poll(() => sent).toEqual([message]);
    await expect.poll(dump).not.toContain('secret-token');
  });

  it('are tried again after a failure, and the log never shows the link', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) });
    mailServerIsUp = false;
    await queues.sendMessage(message);
    await work({ logger });
    await expect.poll(() => lines.join('')).toContain('will run again');
    expect(sent).toEqual([]);
    expect(lines.join('')).not.toContain('secret-token');

    // The next attempt is planned for later, so this moves it to now.
    mailServerIsUp = true;
    const [id] = await redis.zrange('bull:email:delayed', 0, -1);
    const { Job, Queue } = await import('bullmq');
    const queue = new Queue('email', { connection: redis });
    await (await Job.fromId(queue, id!))!.promote();
    await expect.poll(() => sent).toEqual([message]);
    await queue.close();
  });

  it('are sent directly while Redis is down', async () => {
    const mailer = createQueuedMailer({ queues, direct, logger: t.dependencies().logger });
    redis.disconnect();
    await vi.waitFor(() => expect(redis.status).toBe('end'));
    const started = Date.now();
    await mailer.send(message);
    expect(sent).toEqual([message]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe('notifications', () => {
  let world: World;
  let agent: Person;
  beforeEach(async () => {
    world = await t.createWorld();
    agent = await t.join(world, 'agent');
  });
  const assign = () => h.createTicket(world.owner, { assignedAgentId: agent.id });
  const unread = async () =>
    dataOf<{ count: number }>(await t.as(agent).get('/notifications/unread-count').expect(200))
      .count;

  it('travel from a request through both queues to the inbox', async () => {
    listen();
    await work();
    const { number } = await assign();
    await expect.poll(unread).toBe(1);
    await expect
      .poll(() => sent.map(({ to, subject }) => [to, subject]))
      .toEqual([[agent.email, `[#${number}] Assigned to you`]]);
    expect(await dump()).not.toContain('The page stays empty.');
  });

  it('wait in Redis while no worker runs', async () => {
    listen();
    await assign();
    await t.background.idle();
    expect(await unread()).toBe(0);
    await work();
    await expect.poll(unread).toBe(1);
  });

  it('are made at once while Redis is down', async () => {
    listen();
    redis.disconnect();
    await vi.waitFor(() => expect(redis.status).toBe('end'));
    await assign();
    await t.background.idle();
    expect(await unread()).toBe(1);
    expect(sent).toHaveLength(1);
  });
});

describe('schedules', () => {
  it('come back by themselves after Redis was wiped, and jobs run again', async () => {
    await work({ ensureSchedulesMs: 100 });
    expect(await schedules()).toBe(SCHEDULES.length);
    await redis.flushdb();
    await expect.poll(schedules, { timeout: 3_000 }).toBe(SCHEDULES.length);
    await queues.sendMessage(message);
    await expect.poll(() => sent, { timeout: 5_000 }).toEqual([message]);
  });

  it('are not moved by checking them, which would delay them for ever', async () => {
    await queues.ensureSchedules({ replace: true });
    const planned = () => redis.zrange('bull:maintenance:delayed', 0, -1, 'WITHSCORES');
    const before = await planned();
    expect(before.length).toBeGreaterThan(0);
    await queues.ensureSchedules();
    expect(await planned()).toEqual(before);
  });
});

describe('the relay from the worker to the API', () => {
  const event: TicketChanged = {
    organizationId: NO_ID,
    ticketId: NO_ID,
    number: 1_001,
    version: 2,
    customerId: NO_ID,
    before: null,
    after: { teamId: NO_ID, agentId: null, status: 'open', deleted: false },
  };

  it('carries what open screens must know', async () => {
    const { logger } = t.dependencies();
    const heard: TicketChanged[] = [];
    const fail = (error: unknown) => {
      throw error;
    };
    cleanUp.unshift(await receiveFromWorker({ redis, logger }));
    cleanUp.unshift(subscribe('ticket.changed', (news) => heard.push(news), fail));
    // Both ends are in this process, so sending stops before the news comes back.
    const stop = sendToApi({ redis, logger });
    publish('ticket.changed', event);
    stop();
    await expect.poll(() => heard).toEqual([event, event]);
  });

  it('ignores anything else that arrives', async () => {
    const { logger } = t.dependencies();
    const ended: unknown[] = [];
    cleanUp.unshift(await receiveFromWorker({ redis, logger }));
    cleanUp.unshift(
      subscribe(
        'sessions.ended',
        (news) => ended.push(news),
        () => undefined,
      ),
    );
    const channel = `deskora:${redis.options.db}:events`;
    await redis.publish(channel, 'not json');
    await redis.publish(
      channel,
      JSON.stringify({ name: 'sessions.ended', event: { userId: 'x' } }),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(ended).toEqual([]);
  });
});
