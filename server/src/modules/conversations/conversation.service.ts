import type {
  ApiCursorPage,
  ListMessagesQuery,
  Message,
  PortalMessage,
  PostMessageInput,
  PostPortalMessageInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import { publish } from '../../events/domain-events';
import type { CustomerContext } from '../../tenancy/customer-context';
import { customerActor, staffActor, type Actor } from '../../tenancy/history-fields';
import { toId } from '../../tenancy/scoped';
import { requirePermission, type TenantContext } from '../../tenancy/tenant-context';
import { decodeCursor, toCursorPage } from '../../utils/cursor';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as attachments from '../attachments/attachment-records.service';
import * as notifications from '../notifications/notification.service';
import * as tickets from '../tickets/ticket.service';
import { Types } from 'mongoose';
import * as repository from './message.repository';
import { toMessages, toPortalMessage } from './message.view';

type LoadedTicket = Awaited<ReturnType<typeof tickets.requireVisible>>;

/** Someone in a conversation. `loadTicket` fails if they may not see the ticket. */
interface Participant {
  scope: { organizationId: string; defaultTeamId: string };
  actor: Actor;
  loadTicket: (id: string) => Promise<LoadedTicket>;
}

const asStaff = (tenant: TenantContext): Participant => ({
  scope: tenant,
  actor: staffActor(tenant),
  loadTicket: (id) => tickets.requireVisible(tenant, id),
});
const asCustomer = (customer: CustomerContext): Participant => ({
  scope: customer,
  actor: customerActor(customer),
  loadTicket: (id) => tickets.requireOwn(customer, id),
});

/** `created` is false when this message was already saved by an earlier attempt. */
export interface Posted<T> {
  message: T;
  created: boolean;
}

async function post(
  { scope, actor, loadTicket }: Participant,
  ticketId: string,
  { type, body, clientMessageId, attachmentIds = [] }: PostMessageInput,
): Promise<Posted<Message>> {
  const alreadySent = async (): Promise<Posted<Message> | null> => {
    const sent = await repository.findSent(scope, { ticketId, author: actor, clientMessageId });
    if (!sent) return null;
    const [message] = await toMessages(scope, [sent]);
    return { message: message!, created: false };
  };

  try {
    return await runInTransaction(async () => {
      const ticket = await loadTicket(ticketId);
      // Before the ticket is checked: a retry must succeed even if it was closed meanwhile.
      const earlier = await alreadySent();
      if (earlier) return earlier;

      const createdAt = await tickets.receiveMessage(scope, ticket, { type, actor });
      const _id = new Types.ObjectId();
      await attachments.linkFiles(scope, actor, attachmentIds, {
        ticketId: ticket._id,
        messageId: _id,
        visibility: type === 'public' ? 'public' : 'internal',
      });
      const saved = await repository.create(scope, {
        _id,
        ticketId: ticket._id,
        type,
        author: actor,
        body,
        clientMessageId,
        attachmentIds: attachmentIds.map(toId),
        createdAt,
      });
      const [message] = await toMessages(scope, [saved]);
      publish('message.created', {
        organizationId: scope.organizationId,
        customerId: ticket.customerId.toString(),
        message: message!,
      });
      if (type === 'public') {
        publish('notification.wanted', {
          organizationId: scope.organizationId,
          type: actor.kind === 'customer' ? 'customer_replied' : 'agent_replied',
          ticketId,
          key: `message:${saved.id}`,
        });
      }
      return { message: message!, created: true };
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    // The same message arrived twice at once, and the other one was faster.
    const earlier = await alreadySent();
    if (!earlier) throw error;
    return earlier;
  }
}

async function list(
  { scope, actor, loadTicket }: Participant,
  ticketId: string,
  { cursor, limit }: ListMessagesQuery,
): Promise<ApiCursorPage<Message>> {
  await loadTicket(ticketId);
  const after = cursor ? decodeCursor(cursor) : undefined;
  // One more than asked for shows whether there is a next part.
  const found = await repository.list(scope, actor, ticketId, { after, limit: limit + 1 });
  const { items, meta } = toCursorPage(found, limit);
  return { data: await toMessages(scope, items), meta };
}

/**
 * Remembers the newest message that exists now, and not the current time. A message that is
 * being saved at this moment then still counts as unread.
 */
async function markRead(
  { scope, actor, loadTicket }: Participant,
  ticketId: string,
): Promise<void> {
  await loadTicket(ticketId);
  const reader = {
    kind: actor.kind === 'customer' ? ('customer' as const) : ('staff' as const),
    id: String(actor.id),
  };
  await notifications.markTicketRead(scope, reader, ticketId);
  const [newest] = await repository.list(scope, actor, ticketId, { limit: 1 });
  if (!newest) return;
  await repository.markRead(scope, actor, ticketId, newest.createdAt);
  publish('ticket.read', {
    organizationId: scope.organizationId,
    ticketId,
    reader,
  });
}

export function postAsStaff(tenant: TenantContext, ticketId: string, input: PostMessageInput) {
  requirePermission(tenant, input.type === 'public' ? 'messages.reply' : 'messages.note');
  return post(asStaff(tenant), ticketId, input);
}

export async function postAsCustomer(
  customer: CustomerContext,
  ticketId: string,
  input: PostPortalMessageInput,
): Promise<Posted<PortalMessage>> {
  const posted = await post(asCustomer(customer), ticketId, { ...input, type: 'public' });
  return { ...posted, message: toPortalMessage(posted.message) };
}

export const listForStaff = (tenant: TenantContext, ticketId: string, query: ListMessagesQuery) =>
  list(asStaff(tenant), ticketId, query);

export async function listForCustomer(
  customer: CustomerContext,
  ticketId: string,
  query: ListMessagesQuery,
): Promise<ApiCursorPage<PortalMessage>> {
  const { data, meta } = await list(asCustomer(customer), ticketId, query);
  return { data: data.map(toPortalMessage), meta };
}

export const markReadByStaff = (tenant: TenantContext, ticketId: string) =>
  markRead(asStaff(tenant), ticketId);
export const markReadByCustomer = (customer: CustomerContext, ticketId: string) =>
  markRead(asCustomer(customer), ticketId);

/** For someone who opens a ticket on a live connection. Fails if they may not see it. */
async function open({ scope, actor, loadTicket }: Participant, ticketId: string) {
  const { version, customerId } = await loadTicket(ticketId);
  const [newest] = await repository.list(scope, actor, ticketId, { limit: 1 });
  return {
    version,
    customerId: customerId.toString(),
    latestMessageId: newest?.id ?? null,
  };
}
export const openForStaff = (tenant: TenantContext, ticketId: string) =>
  open(asStaff(tenant), ticketId);
export const openForCustomer = (customer: CustomerContext, ticketId: string) =>
  open(asCustomer(customer), ticketId);
