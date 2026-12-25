/** What a person does with their own notifications. Making them is in notification-delivery. */
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_TYPES,
  type ApiCursorPage,
  type ListNotificationsQuery,
  type Notification,
  type NotificationPreferences,
} from '@deskora/shared';
import { publish } from '../../events/domain-events';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { decodeCursor, toCursorPage } from '../../utils/cursor';
import * as memberships from '../memberships/membership.service';
import * as repository from './notification.repository';
import { toNotification } from './notification.view';

export { deleteForTicket } from './notification.repository';

/** So that the number is the same in all tabs. */
const publishRead = ({ organizationId }: TenantScope, membershipId: string) =>
  publish('notifications.read', { organizationId, membershipId });

export async function list(
  tenant: TenantContext,
  { unread, cursor, limit }: ListNotificationsQuery,
): Promise<ApiCursorPage<Notification>> {
  const found = await repository.list(tenant, tenant.membershipId, {
    unread: unread === 'true',
    after: cursor ? decodeCursor(cursor) : undefined,
    // One more than asked for shows whether there is a next part.
    limit: limit + 1,
  });
  const { items, meta } = toCursorPage(found, limit);
  return { data: items.map(toNotification), meta };
}

export const countUnread = (tenant: TenantContext) =>
  repository.countUnread(tenant, tenant.membershipId);

export async function markRead(tenant: TenantContext, id: string): Promise<Notification> {
  const notification = await repository.markRead(tenant, tenant.membershipId, id);
  // The same answer for one of a colleague and one that does not exist.
  if (!notification) throw new AppError('NOT_FOUND', 'This notification does not exist.');
  publishRead(tenant, tenant.membershipId);
  return toNotification(notification);
}

export async function markAllRead(tenant: TenantContext): Promise<void> {
  if (await repository.markAllRead(tenant, tenant.membershipId)) {
    publishRead(tenant, tenant.membershipId);
  }
}

/** Whoever opens a ticket no longer needs to be told about it. */
export async function markTicketRead(
  tenant: TenantScope,
  membershipId: string,
  ticketId: string,
): Promise<void> {
  if (await repository.markAllRead(tenant, membershipId, ticketId)) {
    publishRead(tenant, membershipId);
  }
}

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
