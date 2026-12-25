/**
 * Live connections end in the API, but a job can run in another process. This carries the
 * events that an open screen must hear about from the worker to the API, through Redis.
 */
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { publish, subscribe, type DomainEvents } from './domain-events';

const RELAYED = ['ticket.changed', 'notification.created', 'workspace.access_changed'] as const;
type RelayedName = (typeof RELAYED)[number];
type Envelope = { [N in RelayedName]: { name: N; event: DomainEvents[N] } }[RelayedName];

/** Redis shares channels between its databases, so the name says which one is meant. */
const channelOf = (redis: Redis) => `deskora:${redis.options.db ?? 0}:events`;

/** For the worker process. If Redis is down the news is lost, but never the data. */
export function sendToApi({ redis, logger }: { redis: Redis; logger: Logger }): () => void {
  const report = (error: unknown) => logger.warn({ err: error }, 'A live update was not relayed');
  const stops = RELAYED.map((name) =>
    subscribe(
      name,
      (event) => {
        const envelope = JSON.stringify({ name, event });
        redis.publish(channelOf(redis), envelope).catch(report);
      },
      report,
    ),
  );
  return () => stops.forEach((stop) => stop());
}

/** For the API process. What arrives is published here, as if it had happened here. */
export async function receiveFromWorker({
  redis,
  logger,
}: {
  redis: Redis;
  logger: Logger;
}): Promise<() => void> {
  // A connection that listens cannot be used for anything else.
  const listener = redis.duplicate();
  listener.on('error', (error: Error) => logger.debug({ err: error }, 'Redis error'));
  listener.on('message', (_channel, text: string) => {
    try {
      const { name, event } = JSON.parse(text) as Envelope;
      if (RELAYED.includes(name)) publish(name, event);
    } catch (error) {
      logger.error({ err: error }, 'A relayed event could not be read');
    }
  });
  await listener.connect();
  await listener.subscribe(channelOf(redis));
  return () => listener.disconnect();
}
