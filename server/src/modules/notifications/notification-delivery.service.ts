/** Decides who hears about an event, and how. Runs in a job, after the change is saved. */
import {
  CUSTOMER_NOTIFICATION_TYPES,
  type NotificationType,
  type SlaTarget,
} from '@deskora/shared';
import type { EmailMessage } from '../../config/mailer';
import { publish, type WantedNotification } from '../../events/domain-events';
import type { TenantScope } from '../../tenancy/tenant-context';
import { renderEmail } from '../../utils/email-template';
import * as memberships from '../memberships/membership.service';
import * as organizations from '../organizations/organization.service';
import * as teams from '../teams/team-records.service';
import { canSee } from '../tickets/ticket-access';
import * as tickets from '../tickets/ticket-records.service';
import * as users from '../users/user.service';
import { customerEmail, deliverToCustomer, type CustomerEvent } from './customer-delivery.service';
import type { NotificationDocument } from './notification.model';
import * as repository from './notification.repository';
import { preferencesOf } from './notification.service';
import { toNotification } from './notification.view';

type Member = memberships.MembershipDocument;
type StaffEvent = WantedNotification & { type: NotificationType };
type Ticket = Awaited<ReturnType<typeof tickets.findOne>> & object;

interface Audience {
  members: Member[];
  /** Nobody is responsible yet, so the whole team sees it, but nobody gets an email. */
  inAppOnly?: boolean;
}

const mayReceive = (member: Member, ticket: Ticket) =>
  member.status === 'active' &&
  canSee(
    { role: member.role, membershipId: member.id, teamIds: member.teamIds.map(String) },
    tickets.stateOf(ticket),
  );

/** The people around a ticket, without those who may not see it. */
async function peopleOf(tenant: TenantScope, ticket: Ticket) {
  const teamId = ticket.assignedTeamId.toString();
  const [active, [team]] = await Promise.all([
    memberships.listMembers(tenant, { status: 'active' }),
    teams.findByIds(tenant, [teamId]),
  ]);
  const members = active.filter((member) => mayReceive(member, ticket));
  const withId = (id: { toString(): string } | null | undefined) =>
    members.filter((member) => member.id === id?.toString());
  return {
    assignee: withId(ticket.assignedAgentId),
    lead: withId(team?.leadMembershipId),
    team: members.filter((member) => member.teamIds.some((id) => id.toString() === teamId)),
    admins: members.filter(({ role }) => role !== 'agent'),
  };
}

async function audienceOf(
  tenant: TenantScope,
  { type, assigneeId }: StaffEvent,
  ticket: Ticket,
): Promise<Audience> {
  const { assignee, lead, team, admins } = await peopleOf(tenant, ticket);
  switch (type) {
    case 'ticket_assigned':
      return { members: assignee.filter(({ id }) => id === assigneeId) };
    case 'ticket_created':
      // Someone may have claimed it in the meantime.
      return { members: ticket.assignedAgentId ? [] : team };
    case 'customer_replied':
      return assignee.length > 0 ? { members: assignee } : { members: team, inAppOnly: true };
    case 'sla_warning': {
      const responsible = assignee.length > 0 ? assignee : lead;
      return responsible.length > 0 ? { members: responsible } : { members: team, inAppOnly: true };
    }
    case 'sla_breached': {
      const escalation = ticket.sla?.policySnapshot.escalation;
      const members = [
        ...assignee,
        ...(escalation?.notifyTeamLead ? lead : []),
        ...(escalation?.notifyAdmins ? admins : []),
      ];
      return { members: [...new Map(members.map((member) => [member.id, member])).values()] };
    }
  }
}

/** Nobody is told about a workspace that is closed. */
async function findOpenWorkspace({ organizationId }: TenantScope) {
  const organization = await organizations.findById(organizationId);
  return organization?.status === 'active' ? organization : null;
}

/** Later, so that someone who is reading the ticket at this moment gets no email about it. */
const EMAIL_DELAY_MS: Partial<Record<NotificationType, number>> = { customer_replied: 60_000 };

export interface EmailRequest {
  organizationId: string;
  notificationId: string;
  delayMs: number;
}

/**
 * Creates the notifications for one event and asks for their emails. Safe to run again: a
 * person who already has the notification does not get a second one.
 */
export async function deliver(
  event: WantedNotification,
  requestEmail: (request: EmailRequest) => Promise<void>,
): Promise<void> {
  const { organizationId, ticketId } = event;
  const tenant = { organizationId };
  const ticket = await tickets.findOne(tenant, ticketId);
  if (!ticket || ticket.deletedAt || !(await findOpenWorkspace(tenant))) return;

  if (isForCustomer(event)) return deliverToCustomer(event, ticket, requestEmail);
  await deliverToStaff({ ...event, type: event.type as NotificationType }, ticket, requestEmail);
}

const isForCustomer = (event: WantedNotification): event is CustomerEvent =>
  (CUSTOMER_NOTIFICATION_TYPES as readonly string[]).includes(event.type);

async function deliverToStaff(
  event: StaffEvent,
  ticket: Ticket,
  requestEmail: (request: EmailRequest) => Promise<void>,
): Promise<void> {
  const { organizationId, type, key, actorId, target } = event;
  const tenant = { organizationId };
  const { members, inAppOnly = false } = await audienceOf(tenant, event, ticket);
  for (const member of members) {
    const membershipId = member.id;
    const recipient = { kind: 'staff' as const, id: membershipId };
    const wants = preferencesOf(member)[type];
    const email = wants.email && !inAppOnly;
    if (membershipId === actorId || (!wants.inApp && !email)) continue;
    const { notification, created } = await repository.createOnce(tenant, {
      recipient,
      type,
      ticketId: ticket._id,
      data: {
        number: ticket.number,
        subject: ticket.subject,
        target: target ?? null,
        status: null,
      },
      eventKey: key,
      inApp: wants.inApp,
    });
    if (created && wants.inApp) {
      publish('notification.created', {
        organizationId,
        recipient,
        notification: toNotification(notification),
      });
    }
    // Also for an existing one: an earlier attempt may have failed right here.
    if (email && !notification.emailedAt) {
      const delayMs = EMAIL_DELAY_MS[type] ?? 0;
      await requestEmail({ organizationId, notificationId: notification.id, delayMs });
    }
  }
}

const PROMISES: Record<SlaTarget, string> = {
  first_response: 'first response',
  resolution: 'resolution',
};
const TEXTS: Record<NotificationType, (promise: string) => { title: string; text: string }> = {
  ticket_assigned: () => ({
    title: 'Assigned to you',
    text: 'This ticket was assigned to you.',
  }),
  customer_replied: () => ({
    title: 'New reply from the customer',
    text: 'The customer has written a new message.',
  }),
  ticket_created: () => ({
    title: 'New ticket in your team',
    text: 'There is a new ticket in your team, and nobody has claimed it yet.',
  }),
  sla_warning: (promise) => ({
    title: `The ${promise} is due soon`,
    text: `Most of the time for the ${promise} is used.`,
  }),
  sla_breached: (promise) => ({
    title: `The ${promise} is overdue`,
    text: `The time for the ${promise} is over.`,
  }),
};

/**
 * Sends the email of one notification, unless it is no longer needed: the person has read it,
 * left, or may no longer see the ticket.
 */
export async function sendEmail(
  { organizationId, notificationId }: Omit<EmailRequest, 'delayMs'>,
  { appUrl, send }: { appUrl: string; send: (message: EmailMessage) => Promise<void> },
): Promise<void> {
  const tenant = { organizationId };
  const notification = await repository.findById(tenant, notificationId);
  if (!notification || notification.readAt || notification.emailedAt) return;
  const ticket = await tickets.findOne(tenant, notification.ticketId.toString());
  if (!ticket || ticket.deletedAt) return;
  const makeEmail = notification.recipient.kind === 'customer' ? customerEmail : staffEmail;
  const email = await makeEmail(tenant, notification, ticket, appUrl);
  if (!email) return;
  await send(email);
  await repository.markEmailed(tenant, notificationId);
}

async function staffEmail(
  tenant: TenantScope,
  notification: NotificationDocument,
  ticket: Ticket,
  appUrl: string,
): Promise<EmailMessage | null> {
  const [workspace, member] = await Promise.all([
    findOpenWorkspace(tenant),
    memberships.findMember(tenant, notification.recipient.id?.toString() ?? ''),
  ]);
  if (!workspace || !member || !mayReceive(member, ticket)) return null;
  const user = await users.findById(member.userId.toString());
  if (!user) return null;

  const { title, text } = TEXTS[notification.type as NotificationType](
    PROMISES[notification.data?.target ?? 'resolution'],
  );
  return renderEmail(user.email, {
    subject: `[#${ticket.number}] ${title}`,
    // The subject of the ticket, but never a message: an email can be read by others.
    before: `${text} Ticket #${ticket.number}: ${ticket.subject}`,
    link: {
      label: 'Open the ticket',
      url: `${appUrl}/app/${workspace.slug}/tickets/${ticket.number}`,
    },
    after: `You get this email as a member of ${workspace.name}. You can choose your emails under Notifications in Deskora.`,
  });
}
