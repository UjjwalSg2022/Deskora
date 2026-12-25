import type {
  Notification,
  NotificationType,
  PortalNotification,
  CustomerNotificationType,
} from '@deskora/shared';
import type { NotificationDocument } from './notification.model';

const shared = ({ id, ticketId, data, readAt, createdAt }: NotificationDocument) => ({
  id: id,
  ticket: { id: ticketId.toString(), number: data!.number, subject: data!.subject },
  readAt: readAt?.toISOString() ?? null,
  createdAt: createdAt.toISOString(),
});

export function toNotification(notification: NotificationDocument): Notification {
  return {
    ...shared(notification),
    type: notification.type as NotificationType,
    target: notification.data?.target ?? null,
  };
}

export const toPortalNotification = (notification: NotificationDocument): PortalNotification => ({
  ...shared(notification),
  type: notification.type as CustomerNotificationType,
  status: notification.data?.status ?? null,
});
