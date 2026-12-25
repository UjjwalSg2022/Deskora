import type { MessageType } from '@deskora/shared';
import type { Types } from 'mongoose';
import type { Actor } from '../../tenancy/history-fields';
import { anyId, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { olderThan, type Position } from '../../utils/cursor';
import { isDuplicateKey } from '../../utils/mongo-errors';
import { MessageModel, type MessageDocument } from './message.model';
import { TicketReadModel } from './ticket-read.model';

const messages = (tenant: TenantScope) => scoped(MessageModel, tenant);
const reads = (tenant: TenantScope) => scoped(TicketReadModel, tenant);

/** The one place that decides which messages a customer can reach. */
const visibleTo = ({ kind }: Actor) => (kind === 'staff' ? {} : { type: 'public' as const });

export interface NewMessage {
  _id: Types.ObjectId;
  ticketId: Types.ObjectId;
  type: MessageType;
  author: Actor;
  body: string;
  clientMessageId: string;
  attachmentIds: Types.ObjectId[];
  createdAt: Date;
}

export const create = (tenant: TenantScope, fields: NewMessage): Promise<MessageDocument> =>
  messages(tenant).create(fields);

/** The message that this author already sent with this ID. */
export const findSent = (
  tenant: TenantScope,
  {
    ticketId,
    author,
    clientMessageId,
  }: { ticketId: string; author: Actor; clientMessageId: string },
) =>
  messages(tenant)
    .findOne({ ticketId: toId(ticketId), 'author.id': author.id, clientMessageId })
    .exec() as Promise<MessageDocument | null>;

/** Newest first, starting after the given message. */
export const list = (
  tenant: TenantScope,
  reader: Actor,
  ticketId: string,
  { after, limit }: { after?: Position; limit: number },
) =>
  messages(tenant)
    .find({ ticketId: toId(ticketId), ...visibleTo(reader), ...(after && olderThan(after)) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec() as Promise<MessageDocument[]>;

const readBy = ({ kind, id }: Actor) => ({ 'reader.kind': kind, 'reader.id': id });

/** Never moves back, for a slow tab that reports an older message. */
export async function markRead(
  tenant: TenantScope,
  reader: Actor,
  ticketId: string,
  lastReadAt: Date,
): Promise<void> {
  const save = () =>
    reads(tenant).upsertOne(
      { ticketId: toId(ticketId), ...readBy(reader) },
      {
        $max: { lastReadAt },
      },
    );
  try {
    await save();
  } catch (error) {
    // Two tabs created the record together. Now it exists.
    if (!isDuplicateKey(error)) throw error;
    await save();
  }
}

/** Newer messages by other people, for each ticket that has any. */
export async function countUnread(
  tenant: TenantScope,
  reader: Actor,
  ticketIds: string[],
): Promise<Map<string, number>> {
  if (ticketIds.length === 0) return new Map();
  const found = await reads(tenant)
    .find({ ticketId: anyId(ticketIds), ...readBy(reader) })
    .exec();
  const lastRead = new Map(found.map((read) => [read.ticketId.toString(), read.lastReadAt]));
  const rows = await messages(tenant).aggregate<{ _id: Types.ObjectId; count: number }>(
    {
      ...visibleTo(reader),
      'author.id': { $ne: reader.id },
      $or: ticketIds.map((id) => {
        const since = lastRead.get(id);
        return { ticketId: toId(id), ...(since && { createdAt: { $gt: since } }) };
      }),
    },
    { $group: { _id: '$ticketId', count: { $sum: 1 } } },
  );
  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

export async function deleteForTicket(tenant: TenantScope, ticketId: string): Promise<void> {
  await messages(tenant).deleteMany({ ticketId: toId(ticketId) });
  await reads(tenant).deleteMany({ ticketId: toId(ticketId) });
}
