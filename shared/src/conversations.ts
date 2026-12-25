import { z } from 'zod';
import type { Attachment } from './attachments';
import { attachmentIds, cursorLimit } from './fields';
import type { TicketStatus } from './tickets';

/** Customers only ever see `public`. */
export const MESSAGE_TYPES = ['public', 'internal_note'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const MAX_MESSAGE_LENGTH = 10_000;

/** Markdown. Whoever shows it must not render raw HTML. */
const body = z
  .string()
  .trim()
  .min(1, 'Write a message.')
  .max(MAX_MESSAGE_LENGTH, 'Enter at most 10,000 characters.');
/** Chosen by the sender. Sending the same one again returns the message saved the first time. */
const clientMessageId = z.uuid('This message ID is not valid.');

export const listMessagesSchema = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: cursorLimit,
});
export const postMessageSchema = z.strictObject({
  type: z.enum(MESSAGE_TYPES),
  body,
  clientMessageId,
  attachmentIds,
});
/** A customer cannot choose a type, so a note can never come from them. */
export const postPortalMessageSchema = z.strictObject({ body, clientMessageId, attachmentIds });

export type ListMessagesQuery = z.infer<typeof listMessagesSchema>;
export type PostMessageInput = z.infer<typeof postMessageSchema>;
export type PostPortalMessageInput = z.infer<typeof postPortalMessageSchema>;

export type AuthorKind = 'staff' | 'customer';

/** What staff see. */
export interface Message {
  id: string;
  ticketId: string;
  type: MessageType;
  /** `id` is a membership or a customer. */
  author: { kind: AuthorKind; id: string; name: string };
  body: string;
  attachments: Attachment[];
  clientMessageId: string;
  createdAt: string;
}

/** What the customer sees. It has no type and no IDs of staff. */
export interface PortalMessage {
  id: string;
  ticketId: string;
  author: { kind: AuthorKind; name: string };
  body: string;
  attachments: Attachment[];
  clientMessageId: string;
  createdAt: string;
}

export interface PortalTicketStatus {
  ticketId: string;
  status: TicketStatus;
}
