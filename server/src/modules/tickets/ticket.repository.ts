import {
  TICKET_PRIORITIES,
  UNRESOLVED_STATUSES,
  type ListTicketsQuery,
  type RatingScore,
  type TicketActivityType,
  type TicketPriority,
  type TicketStatus,
} from '@deskora/shared';
import mongoose, { type Types } from 'mongoose';
import type { Actor } from '../../tenancy/history-fields';
import { anyId, anyOf, scoped, toId } from '../../tenancy/scoped';
import type { TenantContext, TenantScope } from '../../tenancy/tenant-context';
import { systemScope, type SystemScope } from '../../tenancy/tenant-guard';
import type { Change } from '../../utils/changes';
import { olderThan, type Position } from '../../utils/cursor';
import { isDuplicateKey } from '../../utils/mongo-errors';
import type { StoredSla } from '../sla/sla-clock';
import { CounterModel } from './counter.model';
import { TicketActivityModel, type TicketActivityDocument } from './ticket-activity.model';
import { TicketRatingModel, type TicketRatingDocument } from './ticket-rating.model';
import { TicketModel, type TicketDocument, type TicketFields } from './ticket.model';

const FIRST_NUMBER = 1001;

const tickets = (tenant: TenantScope) => scoped(TicketModel, tenant);
const activities = (tenant: TenantScope) => scoped(TicketActivityModel, tenant);
const unresolved = () => ({ status: anyOf<TicketStatus>([...UNRESOLVED_STATUSES]) });

export const rankOf = (priority: TicketPriority) => TICKET_PRIORITIES.indexOf(priority) + 1;

/**
 * The tickets this person may see: all of them for owners and admins, and for agents those
 * assigned to them or to one of their teams. Every read for a person starts with this.
 */
const visibleTo = ({ role, membershipId, teamIds }: TenantContext) =>
  role === 'agent'
    ? { $or: [{ assignedAgentId: toId(membershipId) }, { assignedTeamId: anyId(teamIds) }] }
    : {};

/**
 * Takes the next number. Call it before the transaction: inside one, every new ticket of
 * the organization would wait for the one before it. A failed creation leaves a gap.
 */
export async function nextNumber(tenant: TenantScope): Promise<number> {
  const counters = scoped(CounterModel, tenant);
  const raise = () => counters.updateOne({ key: 'ticket' }, { $inc: { value: 1 } });
  const raised = await raise();
  if (raised) return raised.value;
  try {
    return (await counters.create({ key: 'ticket', value: FIRST_NUMBER })).value;
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    // Another first ticket created the counter a moment ago.
    return (await raise())!.value;
  }
}

export type NewTicket = Pick<
  TicketFields,
  | 'number'
  | 'subject'
  | 'description'
  | 'customerId'
  | 'assignedTeamId'
  | 'assignedAgentId'
  | 'categoryId'
  | 'tagIds'
  | 'priority'
  | 'channel'
> & { createdBy: Actor; sla: (StoredSla & { policyId: Types.ObjectId }) | null };

export const create = (tenant: TenantScope, fields: NewTicket) =>
  tickets(tenant).create({
    ...fields,
    priorityRank: rankOf(fields.priority),
  }) as Promise<TicketDocument>;

export const findVisible = (tenant: TenantContext, id: string) =>
  tickets(tenant)
    .findOne({ _id: toId(id), deletedAt: null, ...visibleTo(tenant) })
    .exec() as Promise<TicketDocument | null>;

export const findDeletedOrNot = (tenant: TenantContext, id: string) =>
  tickets(tenant)
    .findOne({ _id: toId(id), ...visibleTo(tenant) })
    .exec() as Promise<TicketDocument | null>;

/** For the customer themselves. */
export const findOwn = (tenant: TenantScope, id: string, customerId: string) =>
  tickets(tenant)
    .findOne({ _id: toId(id), deletedAt: null, customerId: toId(customerId) })
    .exec() as Promise<TicketDocument | null>;

export async function listOwnPage(
  tenant: TenantScope,
  customerId: string,
  { status, page, limit }: { status?: TicketStatus[]; page: number; limit: number },
): Promise<{ found: TicketDocument[]; total: number }> {
  const filter = () => ({
    customerId: toId(customerId),
    deletedAt: null,
    ...(status && { status: anyOf(status) }),
  });
  const [found, total] = await Promise.all([
    tickets(tenant)
      .find(filter())
      .select('-description')
      // Not by the last change, because the order would then show when a note was written.
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .exec() as unknown as Promise<TicketDocument[]>,
    tickets(tenant).count(filter()),
  ]);
  return { found, total };
}

export const addRating = (
  tenant: TenantScope,
  fields: {
    ticketId: Types.ObjectId;
    customerId: Types.ObjectId;
    agentId: Types.ObjectId | null | undefined;
    teamId: Types.ObjectId;
    score: RatingScore;
    comment?: string;
  },
) => scoped(TicketRatingModel, tenant).create(fields);

export const findRating = (tenant: TenantScope, ticketId: string) =>
  scoped(TicketRatingModel, tenant)
    .findOne({ ticketId: toId(ticketId) })
    .exec() as Promise<TicketRatingDocument | null>;

export type TicketChanges = Partial<
  Record<
    | keyof TicketFields
    | 'metrics.resolutionMinutes'
    | 'metrics.firstResponseMinutes'
    | `sla.${string}`,
    unknown
  >
>;

/**
 * Notes that a message arrived. The version stays, so a reply never blocks someone who is
 * editing the ticket. Inside a transaction, two messages for one ticket wait for each other.
 */
export const touch = (tenant: TenantScope, ticketId: string, changes: TicketChanges) =>
  tickets(tenant).updateOne({ _id: toId(ticketId) }, { $set: changes }) as Promise<TicketDocument>;

/** Saves only if nobody changed the ticket since it was read, and raises the version. */
export const update = (
  tenant: TenantScope,
  { id, version }: { id: string; version: number },
  changes: TicketChanges,
) =>
  tickets(tenant).updateOne(
    { _id: toId(id), version },
    { $set: changes, $inc: { version: 1 } },
  ) as Promise<TicketDocument | null>;

const CLOCKS = ['sla.firstResponse', 'sla.resolution'];

/** Promises that are broken and still open, also when no job has noted it yet. */
const overdue = () => ({
  ...unresolved(),
  $or: CLOCKS.map((clock) => ({
    [`${clock}.metAt`]: null,
    $or: [
      { [`${clock}.breachedAt`]: mongoose.trusted({ $type: 'date' }) },
      { [`${clock}.dueAt`]: mongoose.trusted({ $lte: new Date() }) },
    ],
  })),
});

/** At least one clock has used most of its time, and none is broken. */
const dueSoon = () => {
  const now = new Date();
  return {
    $or: CLOCKS.map((clock) => ({
      [`${clock}.warnAt`]: mongoose.trusted({ $lte: now }),
      [`${clock}.dueAt`]: mongoose.trusted({ $gt: now }),
      [`${clock}.breachedAt`]: null,
    })),
  };
};

function searchFilter(q: string) {
  const number = /^#(\d{1,9})$/.exec(q)?.[1];
  return number ? { number: Number(number) } : { $text: mongoose.trusted({ $search: q }) };
}

function listFilter(tenant: TenantContext, query: ListTicketsQuery) {
  const { assignedAgentId: agent, createdFrom, createdTo } = query;
  const byId = (field: string, id: string | undefined) => (id ? { [field]: toId(id) } : {});
  return {
    ...visibleTo(tenant),
    // In a list of their own, because other parts also use $or and status.
    ...(query.sla && { $and: [query.sla === 'breached' ? overdue() : dueSoon()] }),
    deletedAt: query.deleted ? mongoose.trusted({ $ne: null }) : null,
    ...(query.q && searchFilter(query.q)),
    ...(query.status && { status: anyOf(query.status) }),
    ...(query.priority && { priority: anyOf(query.priority) }),
    ...(agent && {
      assignedAgentId:
        agent === 'unassigned' ? null : toId(agent === 'me' ? tenant.membershipId : agent),
    }),
    ...byId('assignedTeamId', query.assignedTeamId),
    ...byId('categoryId', query.categoryId),
    ...byId('tagIds', query.tagId),
    ...byId('customerId', query.customerId),
    ...((createdFrom ?? createdTo) && {
      createdAt: mongoose.trusted({
        ...(createdFrom && { $gte: new Date(createdFrom) }),
        ...(createdTo && { $lte: new Date(createdTo) }),
      }),
    }),
  };
}

export async function listPage(
  tenant: TenantContext,
  query: ListTicketsQuery,
): Promise<{ tickets: TicketDocument[]; total: number }> {
  const { sort, page, limit } = query;
  const direction = sort.startsWith('-') ? -1 : 1;
  const order: Record<string, 1 | -1> =
    sort === 'dueAt'
      ? { 'sla.dueRank': -1, _id: 1 }
      : { [sort.replace('-', '')]: direction, _id: direction };
  const [found, total] = await Promise.all([
    tickets(tenant)
      .find(listFilter(tenant, query))
      .select('-description')
      .sort(order)
      .skip((page - 1) * limit)
      .limit(limit)
      .exec() as unknown as Promise<TicketDocument[]>,
    tickets(tenant).count(listFilter(tenant, query)),
  ]);
  return { tickets: found, total };
}

export async function countByStatus(
  tenant: TenantContext,
  { customerId }: { customerId?: string } = {},
): Promise<Map<TicketStatus, number>> {
  const rows = await tickets(tenant).aggregate<{ _id: TicketStatus; count: number }>(
    {
      ...visibleTo(tenant),
      deletedAt: null,
      ...(customerId && { customerId: toId(customerId) }),
    },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  );
  return new Map(rows.map((row) => [row._id, row.count]));
}

export const countUnresolved = (tenant: TenantContext, assignedAgentId: string | null) =>
  tickets(tenant).count({
    ...visibleTo(tenant),
    ...unresolved(),
    deletedAt: null,
    assignedAgentId: assignedAgentId && toId(assignedAgentId),
  });

export const countOverdue = (tenant: TenantContext) =>
  tickets(tenant).count({ ...visibleTo(tenant), deletedAt: null, $and: [overdue()] });

export const distinctCustomerIds = async (tenant: TenantContext): Promise<string[]> =>
  (await tickets(tenant).distinct('customerId', { ...visibleTo(tenant), deletedAt: null })).map(
    String,
  );

export const existsForCustomer = async (tenant: TenantContext, customerId: string) =>
  (await tickets(tenant).count({
    ...visibleTo(tenant),
    deletedAt: null,
    customerId: toId(customerId),
  })) > 0;

export const findByIds = (tenant: TenantScope, ids: string[]) =>
  tickets(tenant)
    .find({ _id: anyId(ids) })
    .select('-description')
    .exec() as unknown as Promise<TicketDocument[]>;

/** Neither the version nor the time of the last change moves. */
export const setQuietly = (tenant: TenantScope, id: string, changes: TicketChanges) =>
  tickets(tenant).updateMany({ _id: toId(id) }, { $set: changes }, { timestamps: false });

/** Not a change by a person, so neither the version nor the time of the last change moves. */
export const pullTag = (tenant: TenantScope, tagId: string) =>
  tickets(tenant).updateMany(
    { tagIds: toId(tagId) },
    { $pull: { tagIds: toId(tagId) } },
    { timestamps: false },
  );

export const listUnresolved = (
  tenant: TenantScope,
  filter: { assignedAgentId?: string; assignedTeamId?: string },
) =>
  tickets(tenant)
    .find({
      ...unresolved(),
      deletedAt: null,
      ...(filter.assignedAgentId && { assignedAgentId: toId(filter.assignedAgentId) }),
      ...(filter.assignedTeamId && { assignedTeamId: toId(filter.assignedTeamId) }),
    })
    .select('-description')
    .exec() as unknown as Promise<TicketDocument[]>;

/** Takes tickets from their agent. Nobody works on them now, so In Progress becomes Open. */
export async function unassign(tenant: TenantScope, ids: string[]): Promise<void> {
  const _id = anyId(ids);
  await tickets(tenant).updateMany({ _id, status: 'in_progress' }, { $set: { status: 'open' } });
  await tickets(tenant).updateMany(
    { _id: anyId(ids) },
    { $set: { assignedAgentId: null }, $inc: { version: 1 } },
  );
}

export const moveToTeam = (tenant: TenantScope, ids: string[], teamId: string) =>
  tickets(tenant).updateMany(
    { _id: anyId(ids) },
    { $set: { assignedTeamId: toId(teamId) }, $inc: { version: 1 } },
  );

export interface NewActivity {
  ticketId: Types.ObjectId;
  type: TicketActivityType;
  actor: Actor;
  changes?: Change[];
}

export const addActivities = (tenant: TenantScope, list: NewActivity[]) =>
  activities(tenant).createMany(list as never[]);

/** Newest first, starting after the given entry. */
export const listActivities = (
  tenant: TenantScope,
  ticketId: string,
  { after, limit }: { after?: Position; limit: number },
) =>
  activities(tenant)
    .find({
      ticketId: toId(ticketId),
      ...(after && olderThan(after)),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec() as Promise<TicketActivityDocument[]>;

/**
 * Tickets of all organizations that a job must look at. Only their IDs: everything else is
 * read again within the organization.
 */
async function listDue(
  scope: SystemScope,
  filter: object,
  { limit, except }: { limit: number; except: string[] },
): Promise<{ organizationId: string; ticketId: string }[]> {
  const found = await TicketModel.find({
    ...filter,
    ...(except.length > 0 && { _id: mongoose.trusted({ $nin: except.map(toId) }) }),
  })
    .setOptions(systemScope(scope))
    .select('organizationId')
    .limit(limit)
    .exec();
  return found.map(({ id, organizationId }) => ({
    organizationId: organizationId.toString(),
    ticketId: id,
  }));
}
type DuePage = Parameters<typeof listDue>[2];

export const listSlaDue = (now: Date, page: DuePage) =>
  listDue('sla-sweeper', { 'sla.nextCheckAt': mongoose.trusted({ $lte: now }) }, page);

export const listToClose = (now: Date, page: DuePage) =>
  listDue(
    'ticket-autoclose',
    { status: 'resolved', deletedAt: null, autoCloseAt: mongoose.trusted({ $lte: now }) },
    page,
  );

export const listDeletedBefore = (before: Date, page: DuePage) =>
  listDue('retention-purge', { deletedAt: mongoose.trusted({ $lte: before }) }, page);

/** Removes the ticket, its history and its rating. Returns false if it is no longer deleted. */
export async function erase(tenant: TenantScope, id: string, before: Date): Promise<boolean> {
  const erased = await tickets(tenant).deleteOne({
    _id: toId(id),
    deletedAt: mongoose.trusted({ $lte: before }),
  });
  if (erased) {
    await activities(tenant).deleteMany({ ticketId: toId(id) });
    await scoped(TicketRatingModel, tenant).deleteMany({ ticketId: toId(id) });
  }
  return erased;
}
