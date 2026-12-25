import type { Message, PortalMessage } from '@deskora/shared';
import type { TenantScope } from '../../tenancy/tenant-context';
import * as attachments from '../attachments/attachment-records.service';
import * as customers from '../customers/customer-records.service';
import { findStaffNames } from '../tickets/ticket-records.service';
import type { MessageDocument } from './message.model';

/** Adds the names of the authors and the files, with one query for each kind. */
export async function toMessages(
  tenant: TenantScope,
  documents: MessageDocument[],
): Promise<Message[]> {
  const idsOf = (kind: string) => [
    ...new Set(
      documents.flatMap(({ author }) =>
        author.kind === kind && author.id ? [author.id.toString()] : [],
      ),
    ),
  ];
  const [staff, customerList, files] = await Promise.all([
    findStaffNames(tenant, idsOf('staff')),
    customers.findByIds(tenant, idsOf('customer')),
    attachments.findByIds(
      tenant,
      documents.flatMap(({ attachmentIds }) => attachmentIds.map(String)),
    ),
  ]);
  const customerNames = new Map(customerList.map(({ id, name }) => [id, name]));

  return documents.map((document) => {
    const { author, ticketId, type, body, clientMessageId, createdAt } = document;
    const id = author.id?.toString() ?? '';
    const isCustomer = author.kind === 'customer';
    const name = isCustomer ? customerNames.get(id) : staff.get(id)?.name;
    return {
      id: document.id,
      ticketId: ticketId.toString(),
      type,
      author: { kind: isCustomer ? 'customer' : 'staff', id, name: name ?? 'Unknown' },
      body,
      attachments: document.attachmentIds.flatMap((fileId) => files.get(fileId.toString()) ?? []),
      clientMessageId,
      createdAt: createdAt.toISOString(),
    };
  });
}

/**
 * For customers. The fields are listed one by one, so a new internal field cannot reach
 * them by accident. A note here means that a check before this one has failed.
 */
export function toPortalMessage(message: Message): PortalMessage {
  if (message.type !== 'public') throw new Error('A note must never be sent to a customer');
  const { id, ticketId, author, body, clientMessageId, createdAt } = message;
  const files = message.attachments.map(({ id: fileId, fileName, mimeType, sizeBytes }) => ({
    id: fileId,
    fileName,
    mimeType,
    sizeBytes,
  }));
  return {
    id,
    ticketId,
    author: { kind: author.kind, name: author.name },
    body,
    attachments: files,
    clientMessageId,
    createdAt,
  };
}
