/** What customers hear about: an answer, and a change of the status that they can see. */
import type { CustomerNotificationType, TicketStatus } from '@deskora/shared';
import { publish, type WantedNotification } from '../../events/domain-events';
import type { TenantScope } from '../../tenancy/tenant-context';
import { renderEmail } from '../../utils/email-template';
import * as customers from '../customers/customer-records.service';
import { findPortalOf } from '../portal/portal-access.service';
import type * as tickets from '../tickets/ticket-records.service';
import type { NotificationDocument } from './notification.model';
import * as repository from './notification.repository';
import { toPortalNotification } from './notification.view';

type Ticket = NonNullable<Awaited<ReturnType<typeof tickets.findOne>>>;
export type CustomerEvent = WantedNotification & { type: CustomerNotificationType };

/** Someone who is reading the ticket at this moment needs no email about it. */
const EMAIL_DELAY_MS = 60_000;

/** Null if they were blocked or erased, or the portal is closed. Then there is no way to read it. */
async function findReader(tenant: TenantScope, ticket: Ticket) {
  const [portal, customer] = await Promise.all([
    findPortalOf(tenant.organizationId),
    customers.findPresent(tenant, ticket.customerId.toString()),
  ]);
  return portal && customer?.status === 'active' ? { portal, customer } : null;
}

/** Waiting and closed are shown in the portal, but are no reason for an email. */
const deservesEmail = (type: string, status: TicketStatus | null | undefined) =>
  type === 'agent_replied' || status === 'resolved';

export async function deliverToCustomer(
  { organizationId, type, key, status = undefined }: CustomerEvent,
  ticket: Ticket,
  requestEmail: (request: {
    organizationId: string;
    notificationId: string;
    delayMs: number;
  }) => Promise<void>,
): Promise<void> {
  const tenant = { organizationId };
  const reader = await findReader(tenant, ticket);
  if (!reader) return;
  const recipient = { kind: 'customer' as const, id: reader.customer.id };
  const { notification, created } = await repository.createOnce(tenant, {
    recipient,
    type,
    ticketId: ticket._id,
    data: {
      number: ticket.number,
      subject: ticket.subject,
      target: null,
      status: status ?? null,
    },
    eventKey: key,
    inApp: true,
  });
  if (created) {
    publish('notification.created', {
      organizationId,
      recipient,
      notification: toPortalNotification(notification),
    });
  }
  const wantsEmail = reader.customer.emailNotifications && deservesEmail(type, status);
  if (wantsEmail && !notification.emailedAt) {
    const notificationId = notification.id;
    await requestEmail({ organizationId, notificationId, delayMs: EMAIL_DELAY_MS });
  }
}

/** The email for a notification that is still unread, or null if it is no longer needed. */
export async function customerEmail(
  tenant: TenantScope,
  notification: NotificationDocument,
  ticket: Ticket,
  appUrl: string,
) {
  const reader = await findReader(tenant, ticket);
  if (!reader?.customer.emailNotifications) return null;
  const isReply = notification.type === 'agent_replied';
  // It may have been opened again in the meantime.
  if (!isReply && ticket.status !== 'resolved') return null;

  const { portal, customer } = reader;
  const title = isReply ? 'You have a new reply' : 'Your request is resolved';
  const text = isReply
    ? `${portal.name} has answered your request.`
    : `${portal.name} has marked your request as resolved. If something is still wrong, just reply to it.`;
  return renderEmail(customer.email, {
    subject: `[#${ticket.number}] ${title}`,
    // Never the message itself, because an email can be read by others.
    before: `${text} Request #${ticket.number}: ${ticket.subject}`,
    link: {
      label: 'Open your request',
      url: `${appUrl}/portal/${portal.slug}/tickets/${ticket.id}`,
    },
    after: `You get this email because you asked ${portal.name} for help. You can turn these emails off under Account.`,
  });
}
