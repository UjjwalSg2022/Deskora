import type { Logger } from 'pino';
import type { Mailer } from '../config/mailer';
import type { Queues } from './queues';

/**
 * Hands every email to the queue, where a failed one is tried again. While Redis is down it
 * sends directly, so that people can still confirm their address.
 */
export function createQueuedMailer({
  queues,
  direct,
  logger,
}: {
  queues: Pick<Queues, 'sendMessage'>;
  direct: Mailer;
  logger: Logger;
}): Mailer {
  return {
    async send(message) {
      try {
        await queues.sendMessage(message);
      } catch (error) {
        logger.warn({ err: error }, 'The email queue is not available, sending directly');
        await direct.send(message);
      }
    },
  };
}
