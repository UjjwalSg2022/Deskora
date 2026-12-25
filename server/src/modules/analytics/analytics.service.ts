/** The reports. Each one is about one period and says for whom it was counted. */
import {
  daysBetween,
  hasPermission,
  TICKET_PRIORITIES,
  type AgentsReport,
  type ComparedReport,
  type CsatReport,
  type Report,
  type ReportInterval,
  type ReportQuery,
  type SlaReport,
  type TeamsReport,
  type TicketsReport,
  type TrendReportQuery,
} from '@deskora/shared';
import type { TenantContext } from '../../tenancy/tenant-context';
import { AppError } from '../../utils/app-error';
import { intervalsIn, intervalStart, periodOf, rangeBefore } from '../../utils/calendar';
import * as memberships from '../memberships/membership.service';
import * as organizations from '../organizations/organization.service';
import * as taxonomy from '../taxonomy/taxonomy-records.service';
import * as teams from '../teams/team-records.service';
import * as figures from '../tickets/ticket-figures.service';
import { findStaffNames } from '../tickets/ticket-records.service';
import type { ReportCache } from './report-cache';

const LATEST_COMMENTS = 10;

/** So that a chart has a readable number of points. */
function usualInterval({ from, to }: ReportQuery): ReportInterval {
  const days = daysBetween(from, to);
  if (days <= 31) return 'day';
  return days <= 182 ? 'week' : 'month';
}

/** Adds up days into the days, weeks or months of a trend, also where nothing happened. */
function toTrend<T, N extends object>(
  query: ReportQuery,
  interval: ReportInterval,
  byDay: Map<string | null, T>,
  add: (sum: N, day: T) => N,
  nothing: N,
): (N & { date: string })[] {
  const sums = new Map(intervalsIn(query, interval).map((date) => [date, nothing]));
  for (const [day, value] of byDay) {
    const date = intervalStart(day!, interval);
    sums.set(date, add(sums.get(date) ?? nothing, value));
  }
  return [...sums].map(([date, sum]) => ({ date, ...sum }));
}

/** "Amit" before "Zoya", whoever solved the most first. */
const bySolved =
  <T extends { figures: { solved: { count: number } } }>(nameOf: (row: T) => string) =>
  (a: T, b: T) =>
    b.figures.solved.count - a.figures.solved.count || nameOf(a).localeCompare(nameOf(b));

export function createAnalyticsService({ cached }: { cached: ReportCache }) {
  async function timezoneOf({ organizationId }: TenantContext): Promise<string> {
    const organization = await organizations.findById(organizationId);
    if (!organization) throw new AppError('NOT_FOUND', 'This workspace does not exist.');
    return organization.timezone;
  }

  async function requireTeam(tenant: TenantContext, teamId: string | undefined): Promise<void> {
    if (teamId && (await teams.findByIds(tenant, [teamId])).length === 0) {
      throw new AppError('NOT_FOUND', 'This team does not exist.');
    }
  }

  /**
   * Checks the team, then counts or takes a recent answer. `viewer` says for whom this is, if
   * not everyone with the permission gets the same.
   */
  async function report<Q extends ReportQuery, T extends object>(
    tenant: TenantContext,
    name: string,
    query: Q,
    count: (filter: figures.FiguresFilter, timezone: string) => Promise<T>,
    viewer: unknown = null,
  ): Promise<Report & T> {
    await requireTeam(tenant, query.teamId);
    const timezone = await timezoneOf(tenant);
    const parts = [name, viewer, timezone, Object.entries(query).sort()];
    return cached(tenant.organizationId, parts, async () => ({
      from: query.from,
      to: query.to,
      timezone,
      generatedAt: new Date().toISOString(),
      ...(await count({ period: periodOf(query, timezone), teamId: query.teamId }, timezone)),
    }));
  }

  /** The figures of the period, and those of the period before it. */
  const compare = (tenant: TenantContext, query: ReportQuery, agentId?: string) =>
    report(
      tenant,
      'compare',
      query,
      async (filter, timezone) => {
        const before = periodOf(rangeBefore(query), timezone);
        const [current, previous] = await Promise.all([
          figures.totalFigures(tenant, { ...filter, agentId }),
          figures.totalFigures(tenant, { ...filter, agentId, period: before }),
        ]);
        return { current, previous };
      },
      agentId,
    );

  return {
    overview: (tenant: TenantContext, query: ReportQuery): Promise<ComparedReport> =>
      compare(tenant, query),

    mine: (tenant: TenantContext, query: ReportQuery): Promise<ComparedReport> =>
      compare(tenant, query, tenant.membershipId),

    tickets: (tenant: TenantContext, query: TrendReportQuery): Promise<TicketsReport> =>
      report(tenant, 'tickets', query, async (filter, timezone) => {
        const interval = query.interval ?? usualInterval(query);
        const [byDay, byPriority, byCategory] = await Promise.all([
          figures.countByDay(tenant, filter, timezone),
          figures.countByPriority(tenant, filter),
          figures.countByCategory(tenant, filter),
        ]);
        const nothing = { created: 0, solved: 0 };
        const ids = [...byCategory.keys()].filter((id) => id !== null);
        const categories = await taxonomy.findCategories(tenant, ids);
        const refs = new Map(categories.map(({ id, name }) => [id, { id, name }]));
        return {
          interval,
          trend: toTrend(
            query,
            interval,
            byDay,
            (sum, day) => ({ created: sum.created + day.created, solved: sum.solved + day.solved }),
            nothing,
          ),
          byPriority: TICKET_PRIORITIES.toReversed().map((priority) => ({
            priority,
            ...(byPriority.get(priority) ?? nothing),
          })),
          byCategory: [...byCategory]
            .map(([id, counts]) => ({ category: refs.get(id ?? '') ?? null, ...counts }))
            .sort((a, b) => b.created - a.created || b.solved - a.solved),
        };
      }),

    /** Every agent, and everyone else who had tickets, also if they have left. */
    agents: (tenant: TenantContext, query: ReportQuery): Promise<AgentsReport> =>
      report(tenant, 'agents', query, async (filter) => {
        const [found, agents] = await Promise.all([
          figures.figuresByAgent(tenant, filter),
          memberships.listMembers(tenant, {
            status: 'active',
            role: 'agent',
            teamId: query.teamId,
          }),
        ]);
        const known = [...found.keys()].filter((id) => id !== null);
        const ids = [...new Set([...agents.map(({ id }) => id), ...known])];
        const names = await findStaffNames(tenant, ids);
        const rows = ids
          .map((id) => ({
            agent: names.get(id) ?? { id, name: 'Unknown' },
            figures: found.get(id) ?? figures.NO_FIGURES,
          }))
          .sort(bySolved(({ agent }) => agent.name));
        const withoutAgent = found.get(null);
        return {
          rows: withoutAgent ? [...rows, { agent: null, figures: withoutAgent }] : rows,
        };
      }),

    /** Team leads get the teams that they lead, and other agents get none. */
    teams: async (tenant: TenantContext, query: ReportQuery): Promise<TeamsReport> => {
      const all = await teams.listAll(tenant);
      const own = hasPermission(tenant, 'analytics.org')
        ? all
        : all.filter(
            ({ leadMembershipId }) => leadMembershipId?.toString() === tenant.membershipId,
          );
      const isOwn = own.some(({ id }) => id === query.teamId);
      if (query.teamId && !isOwn && all.some(({ id }) => id === query.teamId)) {
        throw new AppError('FORBIDDEN', 'You can see the reports of teams that you lead.');
      }
      const teamIds = own.map(({ id }) => id);
      return report(
        tenant,
        'teams',
        query,
        async (filter) => {
          const found = await figures.figuresByTeam(tenant, { ...filter, teamIds });
          return {
            rows: own
              .filter(({ id, archivedAt }) =>
                query.teamId ? id === query.teamId : !archivedAt || found.has(id),
              )
              .map(({ id, name, archivedAt }) => ({
                team: { id, name },
                archived: archivedAt !== null,
                figures: found.get(id) ?? figures.NO_FIGURES,
              }))
              .sort(bySolved(({ team }) => team.name)),
          };
        },
        teamIds,
      );
    },

    sla: (tenant: TenantContext, query: ReportQuery): Promise<SlaReport> =>
      report(tenant, 'sla', query, async (filter) => {
        const [total, byPriority] = await Promise.all([
          figures.totalPromises(tenant, filter),
          figures.promisesByPriority(tenant, filter),
        ]);
        return {
          total,
          byPriority: TICKET_PRIORITIES.toReversed().map((priority) => ({
            priority,
            sla: byPriority.get(priority) ?? figures.NO_FIGURES.sla,
          })),
        };
      }),

    csat: (tenant: TenantContext, query: TrendReportQuery): Promise<CsatReport> =>
      report(tenant, 'csat', query, async (filter, timezone) => {
        const interval = query.interval ?? usualInterval(query);
        const [total, scores, byDay, comments] = await Promise.all([
          figures.totalRatings(tenant, filter),
          figures.countScores(tenant, filter),
          figures.ratingsByDay(tenant, filter, timezone),
          figures.latestComments(tenant, filter, LATEST_COMMENTS),
        ]);
        return {
          interval,
          total,
          scores,
          trend: toTrend(
            query,
            interval,
            byDay,
            (sum, day) => ({
              count: sum.count + day.count,
              positive: sum.positive + day.positive,
            }),
            { count: 0, positive: 0 },
          ),
          comments,
        };
      }),
  };
}
export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
