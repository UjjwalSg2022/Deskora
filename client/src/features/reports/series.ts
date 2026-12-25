import type { ReportInterval } from '@deskora/shared';
import { formatDay } from '../../utils/format';
import type { Series } from './charts';

const FIRST = 'var(--color-chart-1)';
const SECOND = 'var(--color-chart-2)';
const MISSED = 'var(--color-chart-missed)';

/** One colour for one meaning, on every report. */
export const CREATED_AND_SOLVED: Series<'created' | 'solved'>[] = [
  { key: 'created', label: 'Created', color: FIRST },
  { key: 'solved', label: 'Solved', color: SECOND },
];
export const PROMISES: Series<'met' | 'breached'>[] = [
  { key: 'met', label: 'In time', color: FIRST },
  { key: 'breached', label: 'Too late', color: MISSED },
];
export const RATINGS: Series<'count'>[] = [{ key: 'count', label: 'Ratings', color: FIRST }];
export const RATING_TREND: Series<'count' | 'positive'>[] = [
  { key: 'count', label: 'All ratings', color: FIRST },
  { key: 'positive', label: 'Ratings of 4 or 5', color: SECOND },
];

const INTERVAL_WORDS: Record<ReportInterval, string> = {
  day: 'Day',
  week: 'Week from',
  month: 'Month',
};

/** Names the points of a trend: "3 Dec" for a day or a week, and "Dec 2026" for a month. */
export const trendLabels = (interval: ReportInterval) => ({
  heading: INTERVAL_WORDS[interval],
  labelOf: (date: string) => formatDay(date, interval === 'month' ? 'month' : 'day'),
  /** Otherwise a cut week looks like a sudden drop. */
  note:
    interval === 'day'
      ? undefined
      : `The first and the last ${interval} only count the days that are in the period.`,
});
