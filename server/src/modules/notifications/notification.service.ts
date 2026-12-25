/** What a person does with their own notifications. Making them is in notification-delivery. */
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_TYPES,
  type ApiCursorPage,
  type ListNotificationsQuery,
  type Notification,
  type NotificationPreferences,
} from '@deskora/shared';
import type { Recipient } from '../../events/domain-events';
import type { TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import * as memberships from '../memberships/membership.service';

import * as own from './own-notifications.service';
import { toNotification } from './notification.view';

export { deleteForTicket, markTicketRead } from './own-notifications.service';

const recipientOf = ({ membershipId }: TenantContext): Recipient => ({
  kind: 'staff',
  id: membershipId,
});

export async function list(
  tenant: TenantContext,
  query: ListNotificationsQuery,
): Promise<ApiCursorPage<Notification>> {
  const { items, meta } = await own.list(tenant, recipientOf(tenant), query);
  return { data: items.map(toNotification), meta };
}

export const countUnread = (tenant: TenantContext) => own.countUnread(tenant, recipientOf(tenant));

export const markRead = async (tenant: TenantContext, id: string): Promise<Notification> =>
  toNotification(await own.markRead(tenant, recipientOf(tenant), id));

export const markAllRead = (tenant: TenantContext) => own.markAllRead(tenant, recipientOf(tenant));

/** Kinds that were added after someone saved their choice have the default. */
export function preferencesOf(member: memberships.MembershipDocument): NotificationPreferences {
  const saved = (member.notificationPreferences ?? {}) as Partial<NotificationPreferences>;
  return Object.fromEntries(
    NOTIFICATION_TYPES.map((type) => [type, saved[type] ?? DEFAULT_NOTIFICATION_PREFERENCES[type]]),
  ) as NotificationPreferences;
}

const missingMember = () => new AppError('NOT_FOUND', 'This person is not a member.');

export async function getPreferences(tenant: TenantContext): Promise<NotificationPreferences> {
  const member = await memberships.findMember(tenant, tenant.membershipId);
  if (!member) throw missingMember();
  return preferencesOf(member);
}

export async function setPreferences(
  tenant: TenantContext,
  notificationPreferences: NotificationPreferences,
): Promise<NotificationPreferences> {
  const changes = { notificationPreferences };
  const member = await memberships.update(tenant, tenant.membershipId, changes);
  if (!member) throw missingMember();
  return preferencesOf(member);
}
