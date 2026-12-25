import {
  canTransition,
  MAX_TAGS,
  type ApiCursorPage,
  type ApiPage,
  type AssignTicketInput,
  type BulkTicketResult,
  type BulkTicketsInput,
  type CreateTicketInput,
  type ListActivityQuery,
  type ListTicketsQuery,
  type MessageType,
  type TicketActivity,
  type TicketActivityType,
  type TicketCounts,
  type TicketDetail,
  type TicketPriority,
  type TicketStatus,
  type TicketSummary,
  type UpdateTicketInput,
} from '@deskora/shared';
import { runInTransaction } from '../../config/database';
import { publish } from '../../events/domain-events';
import { staffActor, type Actor } from '../../tenancy/history-fields';
import { toId } from '../../tenancy/scoped';
import type { CustomerContext } from '../../tenancy/customer-context';
import {
  requirePermission,
  type TenantContext,
  type TenantScope,
} from '../../tenancy/tenant-context';
import { decodeCursor, toCursorPage } from '../../utils/cursor';
import { AppError } from '../../utils/app-error';
import { changesBetween, type Change } from '../../utils/changes';
import { isDuplicateKey } from '../../utils/mongo-errors';
import * as audit from '../audit-logs/audit-log.service';
import * as attachments from '../attachments/attachment-records.service';
import * as customers from '../customers/customer-records.service';
import * as memberships from '../memberships/membership.service';
import * as organizations from '../organizations/organization.service';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import * as teams from '../teams/team-records.service';
import * as records from './ticket-records.service';
import type { TicketDocument } from './ticket.model';
import * as repository from './ticket.repository';
import * as writer from './ticket-writer';
import { findStaffNames } from './staff-names';
import { toDetail, toSummaries } from './ticket.view';

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

const minutesBetween = (from: Date, to: Date) =>
  Math.round((to.getTime() - from.getTime()) / MINUTE_MS);

/** The same answer for a ticket that does not exist and one outside the agent's teams. */
const notFound = () => new AppError('NOT_FOUND', 'This ticket does not exist.');
const invalidField = (path: string, message: string) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', [{ path, message }]);

const targetOf = (ticket: TicketDocument) => ({
  type: 'ticket' as const,
  id: ticket.id,
  label: `#${ticket.number}`,
});

const addActivity = (
  tenant: TenantContext,
  ticket: TicketDocument,
  type: TicketActivityType,
  changes: Change[] = [],
) => writer.addActivity(tenant, staffActor(tenant), ticket, type, changes);

/** Bulk actions have no version: they apply to whatever the ticket is now. */
type Versioned<T> = Omit<T, 'version'> & { version?: number };

/** Reads the ticket inside the transaction and checks that the caller saw this version. */
async function load(
  tenant: TenantContext,
  id: string,
  version: number | undefined,
): Promise<TicketDocument> {
  const ticket = await repository.findVisible(tenant, id);
  if (!ticket) throw notFound();
  if (version !== undefined && version !== ticket.version) throw writer.versionConflict();
  return ticket;
}

const refuseClosed = (ticket: TicketDocument) => {
  if (ticket.status === 'closed') {
    throw new AppError('TICKET_CLOSED', 'A closed ticket cannot be changed. Create a new one.');
  }
};

/** Agents work in their own teams. Owners and admins can take any ticket. */
const canWorkIn = (member: memberships.MembershipDocument, teamId: string) =>
  member.status === 'active' &&
  (member.role !== 'agent' || member.teamIds.some((id) => id.toString() === teamId));

/** Claims the member, so they cannot leave the team while this transaction runs. */
async function requireAssignee(tenant: TenantContext, agentId: string, teamId: string) {
  const member = await memberships.claim(tenant, agentId);
  if (!member || !canWorkIn(member, teamId)) {
    throw new AppError('INVALID_ASSIGNEE', 'Choose an active member of the team of this ticket.');
  }
}

async function requireTeam(tenant: TenantContext, teamId: string): Promise<void> {
  if (!(await teams.findActive(tenant, teamId))) {
    throw invalidField('assignedTeamId', 'Choose a team from the list.');
  }
}

export const unknownCategory = () => invalidField('categoryId', 'Choose a category from the list.');

export async function requireCategory(tenant: TenantScope, categoryId: string) {
  const category = await taxonomy.findCategory(tenant, categoryId);
  if (!category || category.archivedAt) throw unknownCategory();
  return category;
}

async function requireTags(tenant: TenantContext, tagIds: string[]): Promise<void> {
  if (tagIds.length === 0) return;
  const found = await taxonomy.findTags(tenant, tagIds);
  if (found.length !== tagIds.length) throw invalidField('tagIds', 'Choose tags from the list.');
}

export async function list(
  tenant: TenantContext,
  query: ListTicketsQuery,
): Promise<ApiPage<TicketSummary>> {
  if (query.deleted) requirePermission(tenant, 'tickets.delete');
  const { tickets, total } = await repository.listPage(tenant, query);
  const { page, limit } = query;
  return {
    data: await toSummaries(tenant, tickets),
    meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function count(tenant: TenantContext): Promise<TicketCounts> {
  const [mine, unassigned, overdue, byStatus] = await Promise.all([
    repository.countUnresolved(tenant, tenant.membershipId),
    repository.countUnresolved(tenant, null),
    repository.countOverdue(tenant),
    records.countByStatus(tenant),
  ]);
  return { mine, unassigned, overdue, byStatus };
}

export async function get(tenant: TenantContext, id: string): Promise<TicketDetail> {
  const ticket = await repository.findVisible(tenant, id);
  if (!ticket) throw notFound();
  return toDetail(tenant, ticket);
}

/** An email that is already known links the existing customer, whatever name was typed. */
async function resolveCustomer(
  tenant: TenantContext,
  { customerId, customer }: Pick<CreateTicketInput, 'customerId' | 'customer'>,
): Promise<customers.CustomerDocument> {
  let found: customers.CustomerDocument | null = null;
  if (customer) {
    found =
      (await customers.findByEmail(tenant, customer.email)) ??
      (await customers.create(tenant, customer));
  } else if (customerId) {
    // An agent who has never met this customer has no reason to know the ID.
    const visible = tenant.role !== 'agent' || (await records.hasVisibleTicket(tenant, customerId));
    found = visible ? await customers.findPresent(tenant, customerId) : null;
  }
  if (!found || found.status === 'anonymised')
    throw invalidField('customerId', 'Choose a customer from the list.');
  if (found.status === 'blocked') {
    throw new AppError('CUSTOMER_BLOCKED', 'This customer is blocked.');
  }
  return found;
}

interface OpenedTicket {
  number: number;
  subject: string;
  description: string;
  customerId: string;
  teamId: string;
  agentId: string | null;
  category: Awaited<ReturnType<typeof requireCategory>> | null;
  tagIds: string[];
  priority: TicketPriority;
  attachmentIds: string[] | undefined;
}

/**
 * Saves a new ticket with everything that starts with it. The caller has checked all fields.
 * Call it inside a transaction.
 */
export async function open(
  scope: TenantScope,
  actor: Actor,
  fields: OpenedTicket,
): Promise<TicketDocument> {
  const { number, subject, description, priority, category } = fields;
  const ticket = await repository.create(scope, {
    number,
    subject,
    description,
    customerId: toId(fields.customerId),
    assignedTeamId: toId(fields.teamId),
    assignedAgentId: fields.agentId ? toId(fields.agentId) : null,
    categoryId: category?._id ?? null,
    tagIds: fields.tagIds.map(toId),
    priority,
    channel: actor.kind === 'customer' ? 'portal' : 'staff',
    createdBy: actor,
    sla: await writer.newSla(scope, priority, category?.slaPolicyId?.toString()),
  });
  const files = { ticketId: ticket._id, visibility: 'public' as const };
  await attachments.linkFiles(scope, actor, fields.attachmentIds, files);
  await writer.addActivity(scope, actor, ticket, 'created');
  records.publishChange(scope, null, ticket);
  wantNotification(scope, actor, ticket, fields.agentId ? 'ticket_assigned' : 'ticket_created');
  return ticket;
}

export async function create(
  tenant: TenantContext,
  input: CreateTicketInput,
): Promise<TicketDetail> {
  const { subject, description, categoryId, tagIds = [], priority = 'medium' } = input;
  const number = await repository.nextNumber(tenant);

  const work = () =>
    runInTransaction(async () => {
      const customer = await resolveCustomer(tenant, input);
      const category = categoryId ? await requireCategory(tenant, categoryId) : null;
      await requireTags(tenant, tagIds);
      if (input.assignedTeamId) await requireTeam(tenant, input.assignedTeamId);
      const teamId =
        input.assignedTeamId ?? category?.defaultTeamId?.toString() ?? tenant.defaultTeamId;
      if (input.assignedAgentId) await requireAssignee(tenant, input.assignedAgentId, teamId);

      return open(tenant, staffActor(tenant), {
        number,
        subject,
        description,
        customerId: customer.id,
        teamId,
        agentId: input.assignedAgentId ?? null,
        category,
        tagIds,
        priority,
        attachmentIds: input.attachmentIds,
      });
    });

  try {
    return await toDetail(tenant, await work());
  } catch (error) {
    // Two tickets for the same new customer at once. Now the customer exists.
    if (isDuplicateKey(error)) return toDetail(tenant, await work());
    throw error;
  }
}

/** For something this person did. Who else hears about it, is decided in a job. */
const wantNotification = (
  { organizationId }: TenantScope,
  { kind, id: actorId }: Actor,
  { id, version, assignedAgentId }: TicketDocument,
  type: 'ticket_created' | 'ticket_assigned',
) =>
  publish('notification.wanted', {
    organizationId,
    type,
    ticketId: id,
    key: `${type}:${id}:${version}`,
    ...(kind === 'staff' && { actorId: String(actorId) }),
    ...(assignedAgentId && { assigneeId: assignedAgentId.toString() }),
  });

type EditInput = Versioned<UpdateTicketInput> & { addTagIds?: string[] };

async function edit(
  tenant: TenantContext,
  id: string,
  { version, addTagIds, ...input }: EditInput,
): Promise<TicketDocument> {
  return runInTransaction(async () => {
    const ticket = await load(tenant, id, version);
    refuseClosed(ticket);
    const before = {
      subject: ticket.subject,
      description: ticket.description,
      categoryId: ticket.categoryId?.toString() ?? null,
      tagIds: ticket.tagIds.map(String),
      priority: ticket.priority,
    };
    const wanted = {
      ...input,
      ...(addTagIds && { tagIds: [...new Set([...before.tagIds, ...addTagIds])] }),
    };
    const changes = changesBetween(before, wanted);
    if (changes.length === 0) return ticket;

    const changed = (field: string) => changes.filter((change) => change.field === field);
    if (changed('categoryId').length > 0 && wanted.categoryId) {
      await requireCategory(tenant, wanted.categoryId);
    }
    if (wanted.tagIds) {
      if (wanted.tagIds.length > MAX_TAGS) {
        throw invalidField('tagIds', `A ticket can have at most ${MAX_TAGS} tags.`);
      }
      await requireTags(
        tenant,
        wanted.tagIds.filter((tagId) => !before.tagIds.includes(tagId)),
      );
    }

    const saved = await writer.save(tenant, ticket, {
      ...wanted,
      ...(wanted.priority && { priorityRank: repository.rankOf(wanted.priority) }),
    });
    const entries: [TicketActivityType, Change[]][] = [
      ['priority_changed', changed('priority')],
      ['category_changed', changed('categoryId')],
      ['tags_changed', changed('tagIds')],
      // A description can be long, so the history says only that it changed.
      [
        'details_edited',
        [...changed('subject'), ...changed('description').map(({ field }) => ({ field }))],
      ],
    ];
    for (const [type, list] of entries) {
      if (list.length > 0) await addActivity(tenant, ticket, type, list);
    }
    return saved;
  });
}

async function assign(
  tenant: TenantContext,
  id: string,
  { version, ...input }: Versioned<AssignTicketInput>,
): Promise<TicketDocument> {
  return runInTransaction(async () => {
    const ticket = await load(tenant, id, version);
    refuseClosed(ticket);
    const before = {
      assignedTeamId: ticket.assignedTeamId.toString(),
      assignedAgentId: ticket.assignedAgentId?.toString() ?? null,
    };
    const teamId = input.assignedTeamId ?? before.assignedTeamId;
    if (teamId !== before.assignedTeamId) await requireTeam(tenant, teamId);

    let agentId = input.assignedAgentId;
    if (agentId === undefined) {
      // Only the team was chosen. The agent keeps the ticket if they work there too.
      const current =
        before.assignedAgentId && (await memberships.claim(tenant, before.assignedAgentId));
      agentId = current && canWorkIn(current, teamId) ? current.id : null;
    } else if (agentId) {
      await requireAssignee(tenant, agentId, teamId);
    }

    const after = { assignedTeamId: teamId, assignedAgentId: agentId };
    const changes = changesBetween(before, after);
    if (changes.length === 0) return ticket;
    const released = agentId === null && ticket.status === 'in_progress';
    const saved = await writer.save(tenant, ticket, {
      ...after,
      ...(released && { status: 'open' }),
    });
    const moved = teamId !== before.assignedTeamId;
    await addActivity(tenant, ticket, moved ? 'transferred' : 'assigned', [
      ...changes,
      ...(released ? [{ field: 'status', from: 'in_progress', to: 'open' }] : []),
    ]);
    if (agentId && agentId !== before.assignedAgentId) {
      wantNotification(tenant, staffActor(tenant), saved, 'ticket_assigned');
    }
    return saved;
  });
}

/** Both staff and customers know where tickets without a team go. */
type InDefaultTeam = Pick<TenantContext, 'organizationId' | 'defaultTeamId'>;

/**
 * A ticket that comes back into the queue may point to a team that was archived, or to an
 * agent who has left. Then it goes to the default team, without an agent.
 */
async function currentAssignment(tenant: InDefaultTeam, ticket: TicketDocument) {
  const oldTeamId = ticket.assignedTeamId.toString();
  const team = await teams.findActive(tenant, oldTeamId);
  const assignedTeamId = team ? oldTeamId : tenant.defaultTeamId;
  const agent =
    ticket.assignedAgentId && (await memberships.claim(tenant, ticket.assignedAgentId.toString()));
  const fields = {
    assignedTeamId,
    assignedAgentId: agent && canWorkIn(agent, assignedTeamId) ? agent.id : null,
  };
  const before = {
    assignedTeamId: oldTeamId,
    assignedAgentId: ticket.assignedAgentId?.toString() ?? null,
  };
  return { fields, changes: changesBetween(before, fields) };
}

/** The dates and counters that belong to a status. */
async function fieldsFor(tenant: TenantContext, ticket: TicketDocument, to: TicketStatus) {
  const now = new Date();
  if (to === 'closed') return { closedAt: now, autoCloseAt: null };
  if (to !== 'resolved') return {};
  const organization = await organizations.findById(tenant.organizationId);
  const autoCloseDays = organization?.settings?.autoCloseDays ?? 7;
  return {
    resolvedAt: now,
    resolvedAgentId: ticket.assignedAgentId,
    resolvedTeamId: ticket.assignedTeamId,
    'metrics.resolutionMinutes': minutesBetween(ticket.createdAt, now),
    autoCloseAt: new Date(now.getTime() + autoCloseDays * DAY_MS),
  };
}

async function reopen(
  tenant: InDefaultTeam,
  actor: Actor,
  ticket: TicketDocument,
): Promise<TicketDocument> {
  const { fields, changes } = await currentAssignment(tenant, ticket);
  const saved = await writer.save(tenant, ticket, {
    status: 'open',
    resolvedAt: null,
    'metrics.resolutionMinutes': null,
    autoCloseAt: null,
    reopenCount: ticket.reopenCount + 1,
    ...fields,
  });
  await writer.addActivity(tenant, actor, ticket, 'reopened', [
    { field: 'status', from: ticket.status, to: 'open' },
    ...changes,
  ]);
  return saved;
}

async function changeStatus(
  tenant: TenantContext,
  id: string,
  { version, status }: { version?: number; status: TicketStatus },
): Promise<TicketDocument> {
  return runInTransaction(async () => {
    const ticket = await load(tenant, id, version);
    if (!canTransition(ticket.status, status)) {
      throw new AppError(
        'INVALID_TRANSITION',
        `A ticket cannot go from ${ticket.status} to ${status}.`,
      );
    }
    if (status === 'in_progress' && !ticket.assignedAgentId) {
      throw new AppError('ASSIGNEE_REQUIRED', 'Assign the ticket before work on it starts.');
    }
    if (ticket.status === 'resolved' && status === 'open') {
      return reopen(tenant, staffActor(tenant), ticket);
    }

    const fields = await fieldsFor(tenant, ticket, status);
    const saved = await writer.save(tenant, ticket, { status, ...fields });
    await addActivity(tenant, ticket, 'status_changed', [
      { field: 'status', from: ticket.status, to: status },
    ]);
    writer.tellCustomer(tenant, saved);
    return saved;
  });
}

export const requireVisible = (tenant: TenantContext, id: string): Promise<TicketDocument> =>
  load(tenant, id, undefined);

/** The same answer for a ticket of another customer and one that does not exist. */
export async function requireOwn(customer: CustomerContext, id: string): Promise<TicketDocument> {
  const ticket = await repository.findOwn(customer, id, customer.customerId);
  if (!ticket) throw notFound();
  return ticket;
}

/**
 * What a new message does to its ticket. Call it inside the transaction that saves the
 * message, with the ticket read there. Returns the time of the message.
 */
export async function receiveMessage(
  scope: InDefaultTeam,
  ticket: TicketDocument,
  { type, actor }: { type: MessageType; actor: Actor },
): Promise<Date> {
  refuseClosed(ticket);
  const now = new Date();
  const isFirstResponse =
    type === 'public' && actor.kind === 'staff' && ticket.firstRespondedAt === null;
  const touched = await writer.touch(scope, ticket, {
    // Also for a note, so that nobody can close the ticket at the same moment.
    updatedAt: now,
    ...(type === 'public' && { lastMessageAt: now, lastMessageBy: actor.kind }),
    ...(isFirstResponse && {
      firstRespondedAt: now,
      'metrics.firstResponseMinutes': minutesBetween(ticket.createdAt, now),
    }),
  });

  // Pending waits for the customer, and an answer to a resolved ticket means it is not solved.
  if (actor.kind === 'customer' && ticket.status === 'resolved') {
    await reopen(scope, actor, touched);
  } else if (actor.kind === 'customer' && ticket.status === 'pending') {
    await writer.save(scope, touched, { status: 'open' });
    const changes = [{ field: 'status', from: 'pending', to: 'open' }];
    await writer.addActivity(scope, actor, ticket, 'status_changed', changes);
  } else {
    records.publishChange(scope, ticket, touched);
  }
  return now;
}

async function softDelete(tenant: TenantContext, id: string): Promise<void> {
  await runInTransaction(async () => {
    const ticket = await load(tenant, id, undefined);
    await writer.save(tenant, ticket, {
      deletedAt: new Date(),
      deletedBy: toId(tenant.membershipId),
    });
    await addActivity(tenant, ticket, 'deleted');
    await audit.record(tenant, { action: 'ticket.deleted', target: targetOf(ticket) });
  });
}

export const updateTicket = async (tenant: TenantContext, id: string, input: UpdateTicketInput) =>
  toDetail(tenant, await edit(tenant, id, input));

export const assignTicket = async (tenant: TenantContext, id: string, input: AssignTicketInput) =>
  toDetail(tenant, await assign(tenant, id, input));

export const changeTicketStatus = async (
  tenant: TenantContext,
  id: string,
  input: { version: number; status: TicketStatus },
) => toDetail(tenant, await changeStatus(tenant, id, input));

export const deleteTicket = softDelete;

export async function restoreTicket(tenant: TenantContext, id: string): Promise<TicketDetail> {
  const restored = await runInTransaction(async () => {
    const ticket = await repository.findDeletedOrNot(tenant, id);
    if (!ticket) throw notFound();
    if (!ticket.deletedAt) throw new AppError('NOT_DELETED', 'This ticket is not deleted.');

    const { fields, changes } = writer.isUnresolved(ticket.status)
      ? await currentAssignment(tenant, ticket)
      : { fields: null, changes: [] };
    const released = ticket.status === 'in_progress' && fields?.assignedAgentId === null;
    const saved = await writer.save(tenant, ticket, {
      deletedAt: null,
      deletedBy: null,
      ...fields,
      ...(released && { status: 'open' }),
    });
    await addActivity(tenant, ticket, 'restored', [
      ...changes,
      ...(released ? [{ field: 'status', from: 'in_progress', to: 'open' }] : []),
    ]);
    await audit.record(tenant, { action: 'ticket.restored', target: targetOf(ticket) });
    return saved;
  });
  return toDetail(tenant, restored);
}

const BULK_PERMISSIONS = {
  assign: 'tickets.assign',
  status: 'tickets.change_status',
  priority: 'tickets.update',
  add_tags: 'tickets.update',
  delete: 'tickets.delete',
} as const;

function applyBulkAction(
  tenant: TenantContext,
  id: string,
  action: BulkTicketsInput['action'],
): Promise<unknown> {
  switch (action.type) {
    case 'assign': {
      const { assignedTeamId, assignedAgentId } = action;
      return assign(tenant, id, { assignedTeamId, assignedAgentId });
    }
    case 'status':
      return changeStatus(tenant, id, { status: action.status });
    case 'priority':
      return edit(tenant, id, { priority: action.priority });
    case 'add_tags':
      return edit(tenant, id, { addTagIds: action.tagIds });
    case 'delete':
      return softDelete(tenant, id);
  }
}

/** Each ticket is its own transaction with the same checks as a single request. */
export async function bulk(
  tenant: TenantContext,
  { ticketIds, action }: BulkTicketsInput,
  onUnexpectedError: (error: unknown) => void,
): Promise<BulkTicketResult[]> {
  requirePermission(tenant, BULK_PERMISSIONS[action.type]);
  const results: BulkTicketResult[] = [];
  for (const id of ticketIds) {
    try {
      await applyBulkAction(tenant, id, action);
      results.push({ id, ok: true });
    } catch (error) {
      // The tickets before this one are already saved, so the caller must get the full list.
      if (!(error instanceof AppError)) onUnexpectedError(error);
      const { code, message } =
        error instanceof AppError
          ? error
          : new AppError('INTERNAL_ERROR', 'Something went wrong. Please try again.');
      results.push({ id, ok: false, error: { code, message } });
    }
  }
  return results;
}

export async function listActivity(
  tenant: TenantContext,
  id: string,
  { cursor, limit }: ListActivityQuery,
): Promise<ApiCursorPage<TicketActivity>> {
  if (!(await repository.findVisible(tenant, id))) throw notFound();
  const after = cursor ? decodeCursor(cursor) : undefined;
  // One more than asked for shows whether there is a next part.
  const found = await repository.listActivities(tenant, id, { after, limit: limit + 1 });
  const { items, meta } = toCursorPage(found, limit);
  const staffIds = items.flatMap(({ actor }) =>
    actor.kind === 'staff' && actor.id ? [actor.id.toString()] : [],
  );
  const names = await findStaffNames(tenant, [...new Set(staffIds)]);
  return {
    data: items.map(({ id: activityId, type, actor, changes, createdAt }) => ({
      id: activityId,
      type,
      actor: {
        kind: actor.kind,
        id: actor.id?.toString() ?? null,
        name: names.get(actor.id?.toString() ?? '')?.name ?? null,
      },
      changes: (changes ?? []).map(({ field, from, to }) => ({
        field,
        from: from as unknown,
        to: to as unknown,
      })),
      createdAt: createdAt.toISOString(),
    })),
    meta,
  };
}
