import type {
  CustomerNotificationType,
  Message,
  Notification,
  NotificationType,
  PortalNotification,
  SlaTarget,
  TicketStatus,
} from '@deskora/shared';
import { EventEmitter } from 'node:events';
import { afterCommit } from '../config/database';
import type { Principal } from '../modules/auth/principal';

/** What decides who may see a ticket, and what its customer may know about it. */
export interface TicketState {
  teamId: string;
  agentId: string | null;
  status: TicketStatus;
  deleted: boolean;
}

/** A membership or a customer. */
export interface Recipient {
  kind: 'staff' | 'customer';
  id: string;
}

interface InOrganization {
  organizationId: string;
}

export interface TicketChanged extends InOrganization {
  ticketId: string;
  number: number;
  version: number;
  customerId: string;
  /** Empty for a new ticket. */
  before: TicketState | null;
  after: TicketState;
}

export interface WantedNotification extends InOrganization {
  type: NotificationType | CustomerNotificationType;
  ticketId: string;
  /** The same for the same event, so nobody hears about it twice. */
  key: string;
  /** The member who did it does not need to hear about it. */
  actorId?: string;
  /** For an assignment: who it was given to. They may no longer have it. */
  assigneeId?: string;
  /** For the two SLA kinds: which promise. */
  target?: SlaTarget;
  /** For a change that the customer hears about: the new status. */
  status?: TicketStatus;
}

/**
 * What happened, for parts that are not the business of the service where it happened. Live
 * updates and notifications listen.
 */
export interface DomainEvents {
  'ticket.changed': TicketChanged;
  'message.created': InOrganization & { message: Message; customerId: string };
  'ticket.read': InOrganization & {
    ticketId: string;
    reader: { kind: 'staff' | 'customer'; id: string };
  };
  /** Someone may have to hear about this. Who, is decided later in a job. */
  'notification.wanted': WantedNotification;
  'notification.created': InOrganization &
    (
      | { recipient: Recipient & { kind: 'staff' }; notification: Notification }
      | { recipient: Recipient & { kind: 'customer' }; notification: PortalNotification }
    );
  'notifications.read': InOrganization & { recipient: Recipient };
  /** The role, the teams or the status of these members changed. */
  'members.access_changed': InOrganization & { membershipIds: string[] };
  /** The customer was blocked or erased. */
  'customer.access_ended': InOrganization & { customerId: string };
  /** The workspace or its portal was closed. */
  'workspace.access_changed': InOrganization;
  /** One session, or all sessions of a person except the one they are using. */
  'sessions.ended': { sessionId: string } | { principal: Principal; exceptSessionId?: string };
}

type EventName = keyof DomainEvents;

const emitter = new EventEmitter();
emitter.setMaxListeners(50);

/** Inside a transaction, listeners hear about it only after everything is saved. */
export function publish<N extends EventName>(name: N, event: DomainEvents[N]): void {
  afterCommit(() => void emitter.emit(name, event));
}

/**
 * Listeners run at once and in order. One that fails is reported to `onError`, because the
 * change is already saved and the person who made it should get their answer.
 */
export function subscribe<N extends EventName>(
  name: N,
  listener: (event: DomainEvents[N]) => void,
  onError: (error: unknown) => void,
): () => void {
  const safely = (event: DomainEvents[N]) => {
    try {
      listener(event);
    } catch (error) {
      onError(error);
    }
  };
  emitter.on(name, safely);
  return () => void emitter.off(name, safely);
}
