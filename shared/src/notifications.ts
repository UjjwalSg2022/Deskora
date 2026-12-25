import { z } from 'zod';
import { cursorLimit } from './fields';
import type { SlaTarget } from './sla';

/** What staff hear about. Customers get their own kinds with the portal in Phase 8. */
export const NOTIFICATION_TYPES = [
  'ticket_assigned',
  'customer_replied',
  'ticket_created',
  'sla_warning',
  'sla_breached',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationChannels {
  inApp: boolean;
  email: boolean;
}
export type NotificationPreferences = Record<NotificationType, NotificationChannels>;

export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<NotificationPreferences> = {
  ticket_assigned: { inApp: true, email: true },
  customer_replied: { inApp: true, email: true },
  // Every new ticket of a team, so an email for each would be too much.
  ticket_created: { inApp: true, email: false },
  sla_warning: { inApp: true, email: true },
  sla_breached: { inApp: true, email: true },
};

const channels = z.strictObject({ inApp: z.boolean(), email: z.boolean() });
export const notificationPreferencesSchema = z.strictObject(
  Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, channels])) as Record<
    NotificationType,
    typeof channels
  >,
);

export const listNotificationsSchema = z.strictObject({
  unread: z.literal('true').optional(),
  cursor: z.string().max(200).optional(),
  limit: cursorLimit,
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsSchema>;

export interface Notification {
  id: string;
  type: NotificationType;
  /** As it was when the notification was made. */
  ticket: { id: string; number: number; subject: string };
  /** For the two SLA kinds: which promise. */
  target: SlaTarget | null;
  readAt: string | null;
  createdAt: string;
}
