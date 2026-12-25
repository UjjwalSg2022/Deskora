const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' });
const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });

/** Dates are shown in the timezone of the reader's device. */
export const formatDate = (iso: string) => date.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "5 min. ago" up to a week back, and a date before that. */
export function formatAgo(iso: string, now = Date.now()): string {
  const passed = now - Date.parse(iso);
  if (passed < MINUTE) return 'just now';
  if (passed < HOUR) return relative.format(-Math.floor(passed / MINUTE), 'minute');
  if (passed < DAY) return relative.format(-Math.floor(passed / HOUR), 'hour');
  if (passed < 7 * DAY) return relative.format(-Math.floor(passed / DAY), 'day');
  return formatDate(iso);
}

const inUtc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
const DAY_FORMATS = {
  day: inUtc({ day: 'numeric', month: 'short' }),
  month: inUtc({ month: 'short', year: 'numeric' }),
};
/** A calendar day such as 2026-12-24, which is the same day in every timezone. */
export const formatDay = (day: string, look: keyof typeof DAY_FORMATS = 'day') =>
  DAY_FORMATS[look].format(Date.parse(day));

/** 0.873 becomes "87%". Only a full share is 100%, and only nothing is 0%. */
export function formatShare(share: number): string {
  if (share > 0 && share < 0.01) return '<1%';
  return `${share < 1 ? Math.min(99, Math.round(share * 100)) : 100}%`;
}

/** What the browser is set to, such as Asia/Kolkata. */
export const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export const allTimezones = (): string[] =>
  [...new Set(['UTC', deviceTimezone(), ...Intl.supportedValuesOf('timeZone')])].sort();

/** "Acme Support!" becomes "acme-support". */
export const slugFrom = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');

export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;
