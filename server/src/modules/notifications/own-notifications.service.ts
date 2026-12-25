/** The same for staff and for customers: everyone reaches only what was sent to them. */
import type { ListNotificationsQuery } from '@deskora/shared';
import { publish, type Recipient } from '../../events/domain-events';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { decodeCursor, toCursorPage } from '../../utils/cursor';
import type { NotificationDocument } from './notification.model';
import * as repository from './notification.repository';

export { countUnread, deleteForTicket } from './notification.repository';

/** So that the number is the same in all tabs. */
const publishRead = ({ organizationId }: TenantScope, recipient: Recipient) =>
  publish('notifications.read', { organizationId, recipient });

export async function list(
  tenant: TenantScope,
  recipient: Recipient,
  { unread, cursor, limit }: ListNotificationsQuery,
) {
  const found = await repository.list(tenant, recipient, {
    unread: unread === 'true',
    after: cursor ? decodeCursor(cursor) : undefined,
    // One more than asked for shows whether there is a next part.
    limit: limit + 1,
  });
  return toCursorPage(found, limit);
}

export async function markRead(
  tenant: TenantScope,
  recipient: Recipient,
  id: string,
): Promise<NotificationDocument> {
  const notification = await repository.markRead(tenant, recipient, id);
  // The same answer for one of someone else and one that does not exist.
  if (!notification) throw new AppError('NOT_FOUND', 'This notification does not exist.');
  publishRead(tenant, recipient);
  return notification;
}

export async function markAllRead(tenant: TenantScope, recipient: Recipient): Promise<void> {
  if (await repository.markAllRead(tenant, recipient)) publishRead(tenant, recipient);
}

/** Whoever opens a ticket no longer needs to be told about it. */
export async function markTicketRead(
  tenant: TenantScope,
  recipient: Recipient,
  ticketId: string,
): Promise<void> {
  if (await repository.markAllRead(tenant, recipient, ticketId)) publishRead(tenant, recipient);
}
