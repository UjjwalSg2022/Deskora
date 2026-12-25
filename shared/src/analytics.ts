import { z } from 'zod';
import { calendarDay, objectId } from './fields';
import type { SlaTarget } from './sla';
import type { CategoryRef } from './taxonomy';
import type { TeamRef } from './teams';
import type { PersonRef, RatingScore, TicketPriority, TicketStatus } from './tickets';

export const REPORT_INTERVALS = ['day', 'week', 'month'] as const;
export type ReportInterval = (typeof REPORT_INTERVALS)[number];

export const MAX_REPORT_DAYS = 366;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Both days count, so one day alone is 1. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;

const period = {
  /** Calendar days in the timezone of the workspace. Both are included. */
  from: calendarDay,
  to: calendarDay,
  teamId: objectId.optional(),
};
const checkPeriod = ({ from, to }: { from: string; to: string }, context: z.RefinementCtx) => {
  const days = daysBetween(from, to);
  const message =
    days < 1
      ? 'Must not be before the start.'
      : days > MAX_REPORT_DAYS && `Choose at most ${MAX_REPORT_DAYS} days.`;
  if (message) context.addIssue({ code: 'custom', path: ['to'], message });
};

export const reportSchema = z.strictObject(period).superRefine(checkPeriod);
export const trendReportSchema = z
  .strictObject({ ...period, interval: z.enum(REPORT_INTERVALS).optional() })
  .superRefine(checkPeriod);

export type ReportQuery = z.infer<typeof reportSchema>;
export type TrendReportQuery = z.infer<typeof trendReportSchema>;

/** Part of a whole from 0 to 1. Null if there is nothing to divide by, which is not 0%. */
export const shareOf = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** Elapsed time, also at night and on weekends. */
export interface TimeFigures {
  /** How many tickets the times come from. */
  count: number;
  averageMinutes: number | null;
  medianMinutes: number | null;
}
/** Promises that were kept in time or broken. Those that are still open are in neither. */
export interface PromiseFigures {
  met: number;
  breached: number;
}
export interface RatingFigures {
  count: number;
  /** Ratings of 4 or 5. */
  positive: number;
  average: number | null;
}

/** What docs/analytics.md defines, for one period and one workspace, team or agent. */
export interface Figures {
  created: number;
  /** Where the created tickets stand now. */
  byStatus: Record<TicketStatus, number>;
  firstResponse: TimeFigures;
  sla: Record<SlaTarget, PromiseFigures>;
  /** Tickets that were solved in the period, whenever they were created. */
  solved: TimeFigures;
  ratings: RatingFigures;
}

export interface Report {
  from: string;
  to: string;
  timezone: string;
  /** A report can come from a cache, so it can be up to a minute old. */
  generatedAt: string;
}
export interface ComparedReport extends Report {
  current: Figures;
  /** The same number of days, just before. */
  previous: Figures;
}
export interface TicketCreatedAndSolved {
  created: number;
  solved: number;
}
export interface TicketsReport extends Report {
  interval: ReportInterval;
  /** Every day, week or month of the period, named by its first day. */
  trend: (TicketCreatedAndSolved & { date: string })[];
  byPriority: (TicketCreatedAndSolved & { priority: TicketPriority })[];
  byCategory: (TicketCreatedAndSolved & { category: CategoryRef | null })[];
}
export interface AgentsReport extends Report {
  /** `agent` is null for tickets without one. */
  rows: { agent: PersonRef | null; figures: Figures }[];
}
export interface TeamsReport extends Report {
  rows: { team: TeamRef; archived: boolean; figures: Figures }[];
}
export interface SlaReport extends Report {
  total: Record<SlaTarget, PromiseFigures>;
  byPriority: { priority: TicketPriority; sla: Record<SlaTarget, PromiseFigures> }[];
}
export interface CsatReport extends Report {
  interval: ReportInterval;
  total: RatingFigures;
  scores: Record<RatingScore, number>;
  trend: { date: string; count: number; positive: number }[];
  comments: {
    id: string;
    score: RatingScore;
    comment: string;
    createdAt: string;
    ticket: { number: number; subject: string };
    agent: PersonRef | null;
  }[];
}
