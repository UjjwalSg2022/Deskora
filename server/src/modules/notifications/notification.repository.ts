import type {
  CustomerNotificationType,
  NotificationType,
  SlaTarget,
  TicketStatus,
} from '@deskora/shared';
import type { Types } from 'mongoose';
import type { Recipient } from '../../events/domain-events';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { olderThan, type Position } from '../../utils/cursor';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { NotificationModel, type NotificationDocument } from './notification.model';

const LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

const notifications = (tenant: TenantScope) => scoped(NotificationModel, tenant);
const sentTo = ({ kind, id }: Recipient) => ({
  'recipient.kind': kind,
  'recipient.id': toId(id),
});

export interface NewNotification {
  recipient: Recipient;
  type: NotificationType | CustomerNotificationType;
  ticketId: Types.ObjectId;
  data: { number: number; subject: string; target: SlaTarget | null; status: TicketStatus | null };
  eventKey: string;
  inApp: boolean;
}

/** Returns the existing one when this person already heard about the event. */
export async function createOnce(
  tenant: TenantScope,
  { recipient, eventKey, ...fields }: NewNotification,
): Promise<{ notification: NotificationDocument; created: boolean }> {
  try {
    const notification = await notifications(tenant).create({
      ...fields,
      eventKey,
      recipient: { kind: recipient.kind, id: toId(recipient.id) },
      expiresAt: new Date(Date.now() + LIFETIME_MS),
    });
    return { notification: notification, created: true };
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const existing = await notifications(tenant).findOne({ eventKey, ...sentTo(recipient) });
    return { notification: existing as NotificationDocument, created: false };
  }
}

export const findById = (tenant: TenantScope, id: string) =>
  notifications(tenant)
    .findOne({ _id: toId(id) })
    .exec() as Promise<NotificationDocument | null>;

/** Newest first, starting after the given one. */
export const list = (
  tenant: TenantScope,
  recipient: Recipient,
  { unread, after, limit }: { unread: boolean; after?: Position; limit: number },
) =>
  notifications(tenant)
    .find({
      ...sentTo(recipient),
      inApp: true,
      ...(unread && { readAt: null }),
      ...(after && olderThan(after)),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec() as Promise<NotificationDocument[]>;

export const countUnread = (tenant: TenantScope, recipient: Recipient) =>
  notifications(tenant).count({ ...sentTo(recipient), inApp: true, readAt: null });

/** Keeps the first moment when it is read again. */
export async function markRead(
  tenant: TenantScope,
  recipient: Recipient,
  id: string,
): Promise<NotificationDocument | null> {
  const own = { _id: toId(id), ...sentTo(recipient), inApp: true };
  await notifications(tenant).updateMany(
    { ...own, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return await notifications(tenant).findOne(own).exec();
}

/** Returns how many were unread. */
export const markAllRead = (tenant: TenantScope, recipient: Recipient, ticketId?: string) =>
  notifications(tenant).updateMany(
    { ...sentTo(recipient), readAt: null, ...(ticketId && { ticketId: toId(ticketId) }) },
    { $set: { readAt: new Date() } },
  );

export const markEmailed = (tenant: TenantScope, id: string) =>
  notifications(tenant).updateOne({ _id: toId(id) }, { $set: { emailedAt: new Date() } });

export const deleteForTicket = (tenant: TenantScope, ticketId: string) =>
  notifications(tenant).deleteMany({ ticketId: toId(ticketId) });
