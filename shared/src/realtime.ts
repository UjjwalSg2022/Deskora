import { z } from 'zod';
import { API_PREFIX } from './api';
import type { AuthorKind, Message, PortalMessage, PortalTicketStatus } from './conversations';
import type { ErrorCode } from './error-codes';
import { objectId } from './fields';
import type { Notification, PortalNotification } from './notifications';

export const SOCKET_PATH = `${API_PREFIX}/socket`;
/** Two separate channels. What is sent to one can never arrive in the other. */
export const STAFF_NAMESPACE = '/staff';
export const PORTAL_NAMESPACE = '/portal';

export const PRESENCE = ['online', 'offline'] as const;
export type Presence = (typeof PRESENCE)[number];

/** While someone keeps typing, `typing.start` is sent again after this time. */
export const TYPING_REPEAT_MS = 3_000;
/** Without a new `typing.start` for this long, the person has stopped. */
export const TYPING_EXPIRY_MS = 6_000;

export const ticketTargetSchema = z.strictObject({ ticketId: objectId });
export const typingSchema = z.strictObject({ ticketId: objectId, note: z.boolean() });
export const refreshAuthSchema = z.strictObject({ token: z.string().min(1).max(4_000) });

/** The answer to every event that a client sends and waits for. */
export type SocketReply<T = object> = ({ ok: true } & T) | { ok: false; code: ErrorCode };

/** Sent with a refused connection, as `error.data`. */
export interface ConnectionRefusal {
  code: ErrorCode;
}

/** Only says what to load again. The API then checks what this person may see. */
export interface TicketEvent {
  ticketId: string;
  number: number;
  version: number;
}

export interface StaffServerEvents {
  'ticket.created': (event: TicketEvent) => void;
  'ticket.updated': (event: TicketEvent) => void;
  /** Deleted, or moved to where this person cannot see it. */
  'ticket.removed': (event: TicketEvent) => void;
  'message.created': (message: Message) => void;
  /** This person read the ticket, perhaps in another tab. */
  'ticket.read': (event: { ticketId: string }) => void;
  'notification.created': (notification: Notification) => void;
  /** Some were read, perhaps in another tab. */
  'notifications.read': () => void;
  'presence.changed': (event: {
    person: { kind: AuthorKind; id: string };
    /** For a customer: the ticket they have open. */
    ticketId?: string;
    presence: Presence;
  }) => void;
  'typing.changed': (event: {
    ticketId: string;
    person: { kind: AuthorKind; id: string; name: string };
    note: boolean;
    typing: boolean;
  }) => void;
}

export interface PortalServerEvents {
  'message.created': (message: PortalMessage) => void;
  'ticket.status_changed': (event: PortalTicketStatus) => void;
  'ticket.read': (event: { ticketId: string }) => void;
  'notification.created': (notification: PortalNotification) => void;
  /** Some were read, perhaps in another tab. */
  'notifications.read': () => void;
  'typing.changed': (event: { ticketId: string; name: string; typing: boolean }) => void;
}

export interface OpenedTicket {
  /** The newest message, so the client can tell whether it has missed one. */
  latestMessageId: string | null;
}
export interface OpenedStaffTicket extends OpenedTicket {
  version: number;
  customerPresence: Presence;
}

interface CommonClientEvents<Opened> {
  'ticket.open': (
    target: z.infer<typeof ticketTargetSchema>,
    reply: (answer: SocketReply<Opened>) => void,
  ) => void;
  'ticket.leave': (target: z.infer<typeof ticketTargetSchema>) => void;
  /** Sends the new access token before the old one ends. */
  'auth.refresh': (
    input: z.infer<typeof refreshAuthSchema>,
    reply: (answer: SocketReply) => void,
  ) => void;
}

export interface StaffClientEvents extends CommonClientEvents<OpenedStaffTicket> {
  'typing.start': (target: z.infer<typeof typingSchema>) => void;
  'typing.stop': (target: z.infer<typeof typingSchema>) => void;
}
export interface PortalClientEvents extends CommonClientEvents<OpenedTicket> {
  'typing.start': (target: z.infer<typeof ticketTargetSchema>) => void;
  'typing.stop': (target: z.infer<typeof ticketTargetSchema>) => void;
}
