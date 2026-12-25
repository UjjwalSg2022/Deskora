import type { Logger } from 'pino';
import type { Mailer } from '../config/mailer';
import { subscribe } from '../events/domain-events';
import { deliver, sendEmail } from '../modules/notifications/notification-delivery.service';
import type { Queues } from '../queues/queues';
import type { Background } from '../utils/background';

/**
 * Turns events that someone may have to hear about into jobs. While Redis is down it does the
 * work at once, without waiting and without a second attempt.
 */
export function takeInNotifications({
  queues,
  background,
  direct,
  appUrl,
  logger,
}: {
  queues: Pick<Queues, 'notify'>;
  background: Background;
  direct: Mailer;
  appUrl: string;
  logger: Logger;
}): () => void {
  const report = (error: unknown) => logger.error({ err: error }, 'A notification failed');
  const send = (message: Parameters<Mailer['send']>[0]) => direct.send(message);
  return subscribe(
    'notification.wanted',
    (event) =>
      background.run('notification', async () => {
        try {
          await queues.notify(event);
        } catch (error) {
          logger.warn({ err: error }, 'The events queue is not available, notifying directly');
          await deliver(event, (request) => sendEmail(request, { appUrl, send }));
        }
      }),
    report,
  );
}
