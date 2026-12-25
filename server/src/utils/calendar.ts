import type { ReportInterval } from '@deskora/shared';
import { DateTime } from 'luxon';

/** From this moment on, and before that one. */
export interface Period {
  from: Date;
  before: Date;
}
/** Two calendar days such as 2026-12-24. Both are included. */
export interface DayRange {
  from: string;
  to: string;
}

const midnight = (day: string, timezone: string) =>
  DateTime.fromISO(day, { zone: timezone }).startOf('day');

/** A day in the timezone of a workspace. It has 23 or 25 hours when the clocks change. */
export const startOfDay = (day: string, timezone: string): Date =>
  midnight(day, timezone).toJSDate();
export const endOfDay = (day: string, timezone: string): Date =>
  midnight(day, timezone).plus({ days: 1 }).startOf('day').toJSDate();

export const periodOf = ({ from, to }: DayRange, timezone: string): Period => ({
  from: startOfDay(from, timezone),
  before: endOfDay(to, timezone),
});

// Days without a time are counted in UTC, where every day has 24 hours.
const day = (text: string) => DateTime.fromISO(text, { zone: 'utc' });
const textOf = (date: DateTime) => date.toFormat('yyyy-MM-dd');

/** The range of the same length that ends the day before. */
export function rangeBefore({ from, to }: DayRange): DayRange {
  const days = day(to).diff(day(from), 'days').days + 1;
  return {
    from: textOf(day(from).minus({ days })),
    to: textOf(day(from).minus({ days: 1 })),
  };
}

/** The first day of the week or month that this day is in. Weeks start on Monday. */
export const intervalStart = (text: string, interval: ReportInterval): string =>
  textOf(day(text).startOf(interval));

/** Every day, week or month that the range touches, named by its first day. */
export function intervalsIn({ from, to }: DayRange, interval: ReportInterval): string[] {
  const starts: string[] = [];
  let next = day(from).startOf(interval);
  while (textOf(next) <= to) {
    starts.push(textOf(next));
    next = next.plus({ [interval]: 1 });
  }
  return starts;
}
