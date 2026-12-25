import type { NotificationType, SlaTarget } from '@deskora/shared';
import type { Types } from 'mongoose';
import { scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { olderThan, type Position } from '../../utils/cursor';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { NotificationModel, type NotificationDocument } from './notification.model';

const LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

const notifications = (tenant: TenantScope) => scoped(NotificationModel, tenant);
const sentTo = (membershipId: string) => ({
  'recipient.kind': 'staff',
  'recipient.id': toId(membershipId),
});

export interface NewNotification {
  membershipId: string;
  type: NotificationType;
  ticketId: Types.ObjectId;
  data: { number: number; subject: string; target: SlaTarget | null };
  eventKey: string;
  inApp: boolean;
}

/** Returns the existing one when this person already heard about the event. */
export async function createOnce(
  tenant: TenantScope,
  { membershipId, eventKey, ...fields }: NewNotification,
): Promise<{ notification: NotificationDocument; created: boolean }> {
  try {
    const notification = await notifications(tenant).create({
      ...fields,
      eventKey,
      recipient: { kind: 'staff', id: toId(membershipId) },
      expiresAt: new Date(Date.now() + LIFETIME_MS),
    });
    return { notification: notification, created: true };
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    const existing = await notifications(tenant).findOne({ eventKey, ...sentTo(membershipId) });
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
  membershipId: string,
  { unread, after, limit }: { unread: boolean; after?: Position; limit: number },
) =>
  notifications(tenant)
    .find({
      ...sentTo(membershipId),
      inApp: true,
      ...(unread && { readAt: null }),
      ...(after && olderThan(after)),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec() as Promise<NotificationDocument[]>;

export const countUnread = (tenant: TenantScope, membershipId: string) =>
  notifications(tenant).count({ ...sentTo(membershipId), inApp: true, readAt: null });

/** Keeps the first moment when it is read again. */
export async function markRead(
  tenant: TenantScope,
  membershipId: string,
  id: string,
): Promise<NotificationDocument | null> {
  const own = { _id: toId(id), ...sentTo(membershipId), inApp: true };
  await notifications(tenant).updateMany(
    { ...own, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return await notifications(tenant).findOne(own).exec();
}

/** Returns how many were unread. */
export const markAllRead = (tenant: TenantScope, membershipId: string, ticketId?: string) =>
  notifications(tenant).updateMany(
    { ...sentTo(membershipId), readAt: null, ...(ticketId && { ticketId: toId(ticketId) }) },
    { $set: { readAt: new Date() } },
  );

export const markEmailed = (tenant: TenantScope, id: string) =>
  notifications(tenant).updateOne({ _id: toId(id) }, { $set: { emailedAt: new Date() } });

export const deleteForTicket = (tenant: TenantScope, ticketId: string) =>
  notifications(tenant).deleteMany({ ticketId: toId(ticketId) });
