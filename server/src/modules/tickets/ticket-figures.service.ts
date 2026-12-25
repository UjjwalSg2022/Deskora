/** Turns what MongoDB counted into the figures of a report. docs/analytics.md defines them. */
import {
  RATING_SCORES,
  TICKET_STATUSES,
  type CsatReport,
  type Figures,
  type PromiseFigures,
  type RatingFigures,
  type RatingScore,
  type SlaTarget,
  type TicketCreatedAndSolved,
  type TicketStatus,
  type TimeFigures,
} from '@deskora/shared';
import type { TenantScope } from '../../tenancy/tenant-context';
import { findStaffNames } from './staff-names';
import * as repository from './ticket-figures.repository';
import type { CreatedRow, FiguresFilter, RatedRow, SolvedRow } from './ticket-figures.repository';

export type { FiguresFilter };

type Row = Pick<CreatedRow, '_id'>;
const keyOf = ({ _id }: Row) => _id?.toString() ?? null;
const byKey = <T extends Row>(rows: T[]) => new Map(rows.map((row) => [keyOf(row), row]));

const toTimes = (row: SolvedRow | CreatedRow | undefined): TimeFigures => ({
  count: row?.count ?? 0,
  averageMinutes: row?.average ?? null,
  medianMinutes: row?.median ?? null,
});
const toPromises = (row: CreatedRow | undefined): Record<SlaTarget, PromiseFigures> => ({
  first_response: { met: row?.responseMet ?? 0, breached: row?.responseBreached ?? 0 },
  resolution: { met: row?.resolutionMet ?? 0, breached: row?.resolutionBreached ?? 0 },
});
const toRatings = (row: RatedRow | undefined): RatingFigures => ({
  count: row?.count ?? 0,
  positive: row?.positive ?? 0,
  average: row?.average ?? null,
});
const toFigures = (created?: CreatedRow, solved?: SolvedRow, rated?: RatedRow): Figures => ({
  created: created?.created ?? 0,
  byStatus: Object.fromEntries(
    TICKET_STATUSES.map((status) => [status, created?.[status] ?? 0]),
  ) as Record<TicketStatus, number>,
  firstResponse: toTimes(created),
  sla: toPromises(created),
  solved: toTimes(solved),
  ratings: toRatings(rated),
});

export const NO_FIGURES = toFigures();

/** A created ticket belongs to who has it now, a solved one to who solved it. */
const HOLDERS = {
  agent: { created: '$assignedAgentId', solved: '$resolvedAgentId', rated: '$agentId' },
  team: { created: '$assignedTeamId', solved: '$resolvedTeamId', rated: '$teamId' },
  nobody: { created: null, solved: null, rated: null },
};

async function figuresBy(tenant: TenantScope, filter: FiguresFilter, by: keyof typeof HOLDERS) {
  const field = HOLDERS[by];
  const [created, solved, rated] = await Promise.all([
    repository.countCreated(tenant, filter, field.created).then(byKey),
    repository.countSolved(tenant, filter, field.solved).then(byKey),
    repository.countRated(tenant, filter, field.rated).then(byKey),
  ]);
  const keys = new Set([...created.keys(), ...solved.keys(), ...rated.keys()]);
  return new Map(
    [...keys].map((key) => [key, toFigures(created.get(key), solved.get(key), rated.get(key))]),
  );
}

/** Everything together. */
export const totalFigures = async (tenant: TenantScope, filter: FiguresFilter): Promise<Figures> =>
  (await figuresBy(tenant, filter, 'nobody')).get(null) ?? NO_FIGURES;

/** For each agent. The key null holds the tickets that nobody had. */
export const figuresByAgent = (tenant: TenantScope, filter: FiguresFilter) =>
  figuresBy(tenant, filter, 'agent');
export const figuresByTeam = (tenant: TenantScope, filter: FiguresFilter) =>
  figuresBy(tenant, filter, 'team');

/** Created and solved, for each value. Values without a ticket are left out. */
async function countBothBy(
  tenant: TenantScope,
  filter: FiguresFilter,
  created: Parameters<typeof repository.countCreated>[2],
  solved = created,
): Promise<Map<string | null, TicketCreatedAndSolved>> {
  const [begun, done] = await Promise.all([
    repository.countCreated(tenant, filter, created).then(byKey),
    repository.countSolved(tenant, filter, solved).then(byKey),
  ]);
  return new Map(
    [...new Set([...begun.keys(), ...done.keys()])].map((key) => [
      key,
      { created: begun.get(key)?.created ?? 0, solved: done.get(key)?.count ?? 0 },
    ]),
  );
}

export const countByDay = (tenant: TenantScope, filter: FiguresFilter, timezone: string) =>
  countBothBy(
    tenant,
    filter,
    repository.dayOf('createdAt', timezone),
    repository.dayOf('resolvedAt', timezone),
  );
export const countByPriority = (tenant: TenantScope, filter: FiguresFilter) =>
  countBothBy(tenant, filter, '$priority');
export const countByCategory = (tenant: TenantScope, filter: FiguresFilter) =>
  countBothBy(tenant, filter, '$categoryId');

export async function promisesByPriority(tenant: TenantScope, filter: FiguresFilter) {
  const rows = await repository.countCreated(tenant, filter, '$priority');
  return new Map(rows.map((row) => [keyOf(row), toPromises(row)]));
}
export const totalPromises = async (tenant: TenantScope, filter: FiguresFilter) =>
  toPromises((await repository.countCreated(tenant, filter, null))[0]);

export const totalRatings = async (tenant: TenantScope, filter: FiguresFilter) =>
  toRatings((await repository.countRated(tenant, filter, null))[0]);

export async function countScores(
  tenant: TenantScope,
  filter: FiguresFilter,
): Promise<Record<RatingScore, number>> {
  const rows = byKey(await repository.countRated(tenant, filter, '$score'));
  return Object.fromEntries(
    RATING_SCORES.map((score) => [score, rows.get(String(score))?.count ?? 0]),
  ) as Record<RatingScore, number>;
}

export const ratingsByDay = async (tenant: TenantScope, filter: FiguresFilter, timezone: string) =>
  byKey(await repository.countRated(tenant, filter, repository.dayOf('createdAt', timezone)));

/** The latest ratings with a comment. */
export async function latestComments(
  tenant: TenantScope,
  filter: FiguresFilter,
  limit: number,
): Promise<CsatReport['comments']> {
  const found = await repository.listComments(tenant, filter, limit);
  const agentIds = found.flatMap(({ agentId }) => (agentId ? [agentId.toString()] : []));
  const [subjects, agents] = await Promise.all([
    repository.findSubjects(
      tenant,
      found.map(({ ticketId }) => ticketId.toString()),
    ),
    findStaffNames(tenant, [...new Set(agentIds)]),
  ]);
  const byId = new Map(subjects.map((ticket) => [ticket.id, ticket]));
  return found.flatMap(({ id, score, comment, createdAt, ticketId, agentId }) => {
    const ticket = byId.get(ticketId.toString());
    if (!ticket) return [];
    return {
      id,
      score,
      comment,
      createdAt: createdAt.toISOString(),
      ticket: { number: ticket.number, subject: ticket.subject },
      agent: agents.get(agentId?.toString() ?? '') ?? null,
    };
  });
}
