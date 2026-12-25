/** The numbers behind the reports. MongoDB does the counting, always within one organization. */
import { TICKET_STATUSES, type RatingScore, type TicketStatus } from '@deskora/shared';
import mongoose, { type Types } from 'mongoose';
import { anyId, scoped, toId } from '../../tenancy/scoped';
import type { TenantScope } from '../../tenancy/tenant-context';
import type { Period } from '../../utils/calendar';
import { TicketRatingModel, type TicketRatingDocument } from './ticket-rating.model';
import { TicketModel } from './ticket.model';

const tickets = (tenant: TenantScope) => scoped(TicketModel, tenant);
const ratings = (tenant: TenantScope) => scoped(TicketRatingModel, tenant);

export interface FiguresFilter {
  period: Period;
  teamId?: string;
  /** Only these teams, for a team lead. */
  teamIds?: string[];
  agentId?: string;
}

type Expression = string | null | Record<string, unknown>;
type GroupId = Types.ObjectId | string | number | null;

/** The calendar day in the timezone of the workspace. */
export const dayOf = (field: string, timezone: string): Expression => ({
  $dateToString: { date: `$${field}`, format: '%Y-%m-%d', timezone },
});

const during = ({ from, before }: Period) => ({ $gte: from, $lt: before });

/** The team and agent have other names, depending on the question. */
function heldBy(
  { teamId, teamIds, agentId }: FiguresFilter,
  fields: { team: string; agent: string },
): Record<string, unknown> {
  return {
    ...(teamIds && { [fields.team]: { $in: teamIds.map(toId) } }),
    ...(teamId && { [fields.team]: toId(teamId) }),
    ...(agentId && { [fields.agent]: toId(agentId) }),
  };
}

const countIf = (condition: unknown) => ({ $sum: { $cond: [condition, 1, 0] } });
const isDate = (field: string) => ({ $eq: [{ $type: `$${field}` }, 'date'] });

/** Like `overdue()` in the ticket list, a promise can be broken before the job has noted it. */
const isBreached = (clock: string, now: Date) => ({
  $or: [
    isDate(`${clock}.breachedAt`),
    { $and: [isDate(`${clock}.dueAt`), { $lte: [`$${clock}.dueAt`, now] }] },
  ],
});
const isMet = (clock: string) => ({
  $and: [isDate(`${clock}.metAt`), { $not: [isDate(`${clock}.breachedAt`)] }],
});

// $avg and $median leave out tickets whose value is null.
const timesOf = (field: string) => ({
  count: countIf({ $isNumber: `$${field}` }),
  average: { $avg: `$${field}` },
  median: { $median: { input: `$${field}`, method: 'approximate' } },
});

export interface CreatedRow extends Record<TicketStatus, number> {
  _id: GroupId;
  created: number;
  count: number;
  average: number | null;
  median: number | null;
  responseMet: number;
  responseBreached: number;
  resolutionMet: number;
  resolutionBreached: number;
}

/** Tickets that were created in the period, with their first reply and their promises. */
export function countCreated(
  tenant: TenantScope,
  filter: FiguresFilter,
  by: Expression,
): Promise<CreatedRow[]> {
  const now = new Date();
  const statuses = TICKET_STATUSES.map((status) => [status, countIf({ $eq: ['$status', status] })]);
  return tickets(tenant).aggregate<CreatedRow>(
    {
      deletedAt: null,
      createdAt: during(filter.period),
      ...heldBy(filter, { team: 'assignedTeamId', agent: 'assignedAgentId' }),
    },
    {
      $group: {
        _id: by,
        created: { $sum: 1 },
        ...(Object.fromEntries(statuses) as Record<string, ReturnType<typeof countIf>>),
        ...timesOf('metrics.firstResponseMinutes'),
        responseMet: countIf(isMet('sla.firstResponse')),
        responseBreached: countIf(isBreached('sla.firstResponse', now)),
        resolutionMet: countIf(isMet('sla.resolution')),
        resolutionBreached: countIf(isBreached('sla.resolution', now)),
      },
    },
  );
}

export interface SolvedRow {
  _id: GroupId;
  count: number;
  average: number | null;
  median: number | null;
}

/** Tickets that were solved in the period. A ticket that was reopened has no such date. */
export const countSolved = (
  tenant: TenantScope,
  filter: FiguresFilter,
  by: Expression,
): Promise<SolvedRow[]> =>
  tickets(tenant).aggregate<SolvedRow>(
    {
      deletedAt: null,
      resolvedAt: during(filter.period),
      ...heldBy(filter, { team: 'resolvedTeamId', agent: 'resolvedAgentId' }),
    },
    { $group: { _id: by, ...timesOf('metrics.resolutionMinutes') } },
  );

/** They still have a rating until they are erased, but no report counts them. */
const deletedIds = (tenant: TenantScope) =>
  tickets(tenant).distinct('_id', {
    deletedAt: mongoose.trusted({ $type: 'date' }),
  }) as Promise<Types.ObjectId[]>;

export interface RatedRow {
  _id: GroupId;
  count: number;
  positive: number;
  average: number;
}

/** Ratings that were given in the period. */
export const countRated = async (
  tenant: TenantScope,
  filter: FiguresFilter,
  by: Expression,
): Promise<RatedRow[]> =>
  ratings(tenant).aggregate<RatedRow>(
    {
      ticketId: { $nin: await deletedIds(tenant) },
      createdAt: during(filter.period),
      ...heldBy(filter, { team: 'teamId', agent: 'agentId' }),
    },
    {
      $group: {
        _id: by,
        count: { $sum: 1 },
        positive: countIf({ $gte: ['$score', 4] }),
        average: { $avg: '$score' },
      },
    },
  );

export type RatingWithComment = TicketRatingDocument & { score: RatingScore; comment: string };

/** Newest first. */
export const listComments = async (
  tenant: TenantScope,
  { period, teamId }: FiguresFilter,
  limit: number,
) =>
  ratings(tenant)
    .find({
      ticketId: mongoose.trusted({ $nin: await deletedIds(tenant) }),
      createdAt: mongoose.trusted({ $gte: period.from, $lt: period.before }),
      comment: mongoose.trusted({ $type: 'string' }),
      ...(teamId && { teamId: toId(teamId) }),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec() as Promise<RatingWithComment[]>;

export const findSubjects = (tenant: TenantScope, ids: string[]) =>
  tickets(tenant)
    .find({ _id: anyId(ids) })
    .select('number subject')
    .exec();
