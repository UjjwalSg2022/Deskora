import type { BusinessHours, SlaHoursMode } from '@deskora/shared';
import { DateTime } from 'luxon';

/** Which time counts for a promise. */
export interface WorkCalendar {
  mode: SlaHoursMode;
  timezone: string;
  businessHours: BusinessHours;
}

const MINUTE_MS = 60_000;
/** Even one working hour a week reaches the longest target within 14 years. */
const MAX_DAYS = 15 * 366;

/** The clock on the wall in the given day. 24:00 is the start of the next day. */
function at(day: DateTime, time: string): number {
  if (time === '24:00') return day.plus({ days: 1 }).startOf('day').toMillis();
  const [hour, minute] = time.split(':').map(Number);
  return day.set({ hour, minute }).toMillis();
}

/**
 * The working periods from this moment on, as real moments. Luxon turns the time on the wall
 * into them, so a day on which the clocks change is an hour shorter or longer, as in life.
 */
function* workingPeriods({ timezone, businessHours }: WorkCalendar, from: number) {
  let day = DateTime.fromMillis(from, { zone: timezone }).startOf('day');
  for (let count = 0; count < MAX_DAYS; count += 1) {
    const { weekday } = day;
    for (const period of businessHours) {
      if (period.weekday !== weekday) continue;
      const start = Math.max(from, at(day, period.start));
      const end = at(day, period.end);
      if (end > start) yield { start, end };
    }
    day = day.plus({ days: 1 }).startOf('day');
  }
}

/** When this many working minutes have passed. */
export function addWorkMinutes(calendar: WorkCalendar, from: Date, minutes: number): Date {
  let remaining = Math.max(0, minutes) * MINUTE_MS;
  const start = from.getTime();
  if (calendar.mode === 'calendar' || remaining === 0) return new Date(start + remaining);
  let last = start;
  for (const period of workingPeriods(calendar, start)) {
    const available = period.end - period.start;
    if (remaining <= available) return new Date(period.start + remaining);
    remaining -= available;
    last = period.end;
  }
  return new Date(last);
}

/** How many working minutes lie between two moments. */
export function workMinutesBetween(calendar: WorkCalendar, from: Date, to: Date): number {
  const [start, end] = [from.getTime(), to.getTime()];
  if (end <= start) return 0;
  if (calendar.mode === 'calendar') return (end - start) / MINUTE_MS;
  let total = 0;
  for (const period of workingPeriods(calendar, start)) {
    if (period.start >= end) break;
    total += Math.min(period.end, end) - period.start;
  }
  return total / MINUTE_MS;
}
