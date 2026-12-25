import { reportSchema, type ReportQuery } from '@deskora/shared';

const DAY_MS = 24 * 60 * 60 * 1000;
const textOf = (date: Date) => date.toISOString().slice(0, 10);
const plusDays = (day: string, days: number) => textOf(new Date(Date.parse(day) + days * DAY_MS));

/** Which day it is now in the workspace, which can differ from the day on this device. */
export function todayIn(timezone: string, now = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const lastDays = (days: number) => (today: string) => ({
  from: plusDays(today, 1 - days),
  to: today,
});

export const PERIODS = {
  '7d': { label: 'Last 7 days', range: lastDays(7) },
  '30d': { label: 'Last 30 days', range: lastDays(30) },
  '90d': { label: 'Last 90 days', range: lastDays(90) },
  month: {
    label: 'This month',
    range: (today: string) => ({ from: `${today.slice(0, 7)}-01`, to: today }),
  },
  last_month: {
    label: 'Last month',
    range: (today: string) => {
      const to = plusDays(`${today.slice(0, 7)}-01`, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    },
  },
} satisfies Record<string, { label: string; range: (today: string) => ReportQuery }>;
export type PeriodName = keyof typeof PERIODS;

export interface ReportFilters {
  /** `custom` uses the two days. */
  period: PeriodName | 'custom';
  from: string;
  to: string;
  team: string;
}

const USUAL_PERIOD = '30d';

/** Reads the address. Anything a person mistyped there is ignored. */
export function readReportFilters(params: URLSearchParams): ReportFilters {
  const text = (name: string) => params.get(name) ?? '';
  const period = text('period');
  const isKnown = period === 'custom' || Object.hasOwn(PERIODS, period);
  const { teamId } = reportSchema.shape;
  return {
    period: isKnown ? (period as ReportFilters['period']) : USUAL_PERIOD,
    from: text('from'),
    to: text('to'),
    team: teamId.safeParse(text('team')).success ? text('team') : '',
  };
}

export function writeReportFilters({ period, from, to, team }: ReportFilters): URLSearchParams {
  return new URLSearchParams({
    ...(period !== USUAL_PERIOD && { period }),
    ...(period === 'custom' && { from, to }),
    ...(team && { team }),
  });
}

export const rangeOf = ({ period, from, to }: ReportFilters, today: string) =>
  period === 'custom' ? { from, to } : PERIODS[period].range(today);

/** What to ask the API, or what is wrong with the days that someone chose. */
export function toReportQuery(
  filters: ReportFilters,
  today: string,
): { query: ReportQuery; problem?: undefined } | { query?: undefined; problem: string } {
  const result = reportSchema.safeParse({
    ...rangeOf(filters, today),
    ...(filters.team && { teamId: filters.team }),
  });
  if (result.success) return { query: result.data };
  const issue = result.error.issues[0];
  const field = issue?.path[0] === 'from' ? 'Start' : 'End';
  return { problem: `${field}: ${issue?.message}` };
}
