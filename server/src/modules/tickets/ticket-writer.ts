/**
 * The one way to save a change to a ticket, for people and for jobs. It keeps the SLA clocks
 * in line with the ticket, so no caller has to think of them.
 */
import {
  TICKET_PRIORITIES,
  UNRESOLVED_STATUSES,
  type TicketActivityType,
  type TicketPriority,
  type TicketStatus,
} from '@deskora/shared';
import { publish } from '../../events/domain-events';
import type { Actor } from '../../tenancy/history-fields';
import { toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import type { Change } from '../../utils/changes';
import * as organizations from '../organizations/organization.service';
import { advanceSla, startSla, type SlaNews, type StoredSla } from '../sla/sla-clock';
import { choosePolicy } from '../sla/sla-records.service';
import type { WorkCalendar } from '../sla/work-time';
import { publishChange } from './ticket-records.service';
import type { TicketDocument } from './ticket.model';
import * as repository from './ticket.repository';

const SYSTEM: Actor = { kind: 'system' };
/** A change to anything else does not touch the clocks. */
const SLA_FIELDS = ['status', 'deletedAt', 'firstRespondedAt', 'priority'] as const;

export const addActivity = (
  scope: TenantScope,
  actor: Actor,
  ticket: TicketDocument,
  type: TicketActivityType,
  changes: Change[] = [],
) =>
  repository.addActivities(scope, [
    { ticketId: ticket._id, type, actor, ...(changes.length > 0 && { changes }) },
  ]);

export const versionConflict = () =>
  new AppError('VERSION_CONFLICT', 'Someone else changed this ticket. Load it again.');

export const isUnresolved = (status: TicketStatus) =>
  (UNRESOLVED_STATUSES as readonly string[]).includes(status);

/** Plain values without anything of Mongoose. Null for tickets from before SLA policies. */
export const slaOf = (ticket: TicketDocument): StoredSla | null =>
  ticket.sla ? (ticket.toObject().sla as unknown as StoredSla) : null;

async function calendarOf({ organizationId }: TenantScope, mode: WorkCalendar['mode']) {
  const organization = await organizations.findById(organizationId);
  if (!organization) throw new Error('The workspace of this ticket does not exist');
  const { timezone, businessHours } = organization.toObject();
  return { mode, timezone, businessHours };
}

/** The clocks of a new ticket, which start now. */
export async function newSla(
  scope: TenantScope,
  priority: TicketPriority,
  policyId: string | undefined,
) {
  const policy = await choosePolicy(scope, policyId);
  if (!policy) return null;
  const calendar = await calendarOf(scope, policy.snapshot.hoursMode);
  return {
    policyId: toId(policy.id),
    ...startSla(policy.snapshot, priority, calendar, new Date()),
  };
}

/** Steps between Open and In Progress are of no interest to the customer. */
const TOLD_STATUSES: readonly TicketStatus[] = ['pending', 'resolved', 'closed'];

/** After staff or a job changed the status. */
export function tellCustomer({ organizationId }: TenantScope, ticket: TicketDocument): void {
  const { id, status, version } = ticket;
  if (!TOLD_STATUSES.includes(status)) return;
  publish('notification.wanted', {
    organizationId,
    type: 'status_changed',
    ticketId: id,
    key: `status:${id}:${version}`,
    status,
  });
}

/** What these changes, or only the passing of time, mean for the clocks. */
async function advance(scope: TenantScope, ticket: TicketDocument, changes: object) {
  const sla = slaOf(ticket);
  if (!sla) return { fields: {}, news: [] };
  const { firstRespondedAt, status, deletedAt, priority } = { ...ticket.toObject(), ...changes };
  const { sla: next, news } = advanceSla(
    sla,
    { status, firstRespondedAt: firstRespondedAt ?? null, deleted: Boolean(deletedAt) },
    await calendarOf(scope, sla.policySnapshot.hoursMode),
    new Date(),
    'priority' in changes ? priority : undefined,
  );
  const { firstResponse, resolution, nextCheckAt, dueRank } = next;
  return {
    fields: {
      'sla.firstResponse': firstResponse,
      'sla.resolution': resolution,
      'sla.nextCheckAt': nextCheckAt,
      'sla.dueRank': dueRank,
    },
    news,
  };
}

async function escalate(scope: TenantScope, ticket: TicketDocument): Promise<TicketDocument> {
  const sla = slaOf(ticket);
  const higher = TICKET_PRIORITIES[TICKET_PRIORITIES.indexOf(ticket.priority) + 1];
  const applies =
    sla?.policySnapshot.escalation.raisePriority &&
    !sla.escalatedAt &&
    !ticket.deletedAt &&
    isUnresolved(ticket.status);
  if (!applies || !higher) return ticket;
  // The targets stay. Otherwise a breach would at once cause the next one.
  const raised = await repository.update(scope, ticket, {
    priority: higher,
    priorityRank: repository.rankOf(higher),
    'sla.escalatedAt': new Date(),
  });
  if (!raised) throw versionConflict();
  await addActivity(scope, SYSTEM, ticket, 'escalated', [
    { field: 'priority', from: ticket.priority, to: higher },
  ]);
  return raised;
}

async function record(
  scope: TenantScope,
  ticket: TicketDocument,
  news: SlaNews[],
  { mayEscalate }: { mayEscalate: boolean },
): Promise<TicketDocument> {
  for (const { kind, target, at } of news) {
    const isBreach = kind === 'breach';
    await addActivity(scope, SYSTEM, ticket, isBreach ? 'sla_breached' : 'sla_warned', [
      { field: 'target', to: target },
    ]);
    publish('notification.wanted', {
      organizationId: scope.organizationId,
      type: isBreach ? 'sla_breached' : 'sla_warning',
      ticketId: ticket.id,
      // Each clock is breached once, but can warn again after a new priority.
      key: `${kind}:${ticket.id}:${target}:${at.getTime()}`,
      target,
    });
  }
  const isBroken = news.some(({ kind }) => kind === 'breach');
  return isBroken && mayEscalate ? escalate(scope, ticket) : ticket;
}

const touchesSla = (changes: object) => SLA_FIELDS.some((field) => field in changes);

type Write = (changes: repository.TicketChanges) => Promise<TicketDocument | null>;

async function write(
  scope: TenantScope,
  ticket: TicketDocument,
  changes: repository.TicketChanges,
  run: Write,
): Promise<TicketDocument> {
  const { fields, news } = touchesSla(changes)
    ? await advance(scope, ticket, changes)
    : { fields: {}, news: [] };
  const saved = await run({ ...changes, ...fields });
  if (!saved) throw versionConflict();
  // Someone who has just chosen a priority should not see another one a moment later.
  return record(scope, saved, news, { mayEscalate: !('priority' in changes) });
}

/** Saves only if nobody changed the ticket since it was read, and raises the version. */
export async function save(
  scope: TenantScope,
  ticket: TicketDocument,
  changes: repository.TicketChanges,
): Promise<TicketDocument> {
  const saved = await write(scope, ticket, changes, (all) => repository.update(scope, ticket, all));
  publishChange(scope, ticket, saved);
  return saved;
}

/** For a message, which leaves the version alone. The caller announces the change. */
export const touch = (
  scope: TenantScope,
  ticket: TicketDocument,
  changes: repository.TicketChanges,
): Promise<TicketDocument> =>
  write(scope, ticket, changes, (all) => repository.touch(scope, ticket.id, all));

/** Notes what the passing of time did to the clocks. Call it inside a transaction. */
export async function checkClocks(scope: TenantScope, ticket: TicketDocument): Promise<void> {
  const { fields, news } = await advance(scope, ticket, {});
  // Not a change by a person, so neither the version nor the time of the last change moves.
  await repository.setQuietly(scope, ticket.id, fields);
  if (news.length === 0) return;
  publishChange(scope, ticket, await record(scope, ticket, news, { mayEscalate: true }));
}
