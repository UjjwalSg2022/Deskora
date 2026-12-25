import type { Notification } from '@deskora/shared';
import type { NotificationDocument } from './notification.model';

export function toNotification(notification: NotificationDocument): Notification {
  const { id, type, ticketId, readAt, createdAt } = notification;
  const { number, subject, target } = notification.data!;
  return {
    id: id,
    type,
    ticket: { id: ticketId.toString(), number, subject },
    target: target ?? null,
    readAt: readAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
  };
}
