import type { BusinessHours } from '@deskora/shared';
import { describe, expect, it } from 'vitest';
import {
  addWorkMinutes,
  workMinutesBetween,
  type WorkCalendar,
} from '../src/modules/sla/work-time';

const HOUR = 60;
const every = (weekdays: number[], start: string, end: string): BusinessHours =>
  weekdays.map((weekday) => ({ weekday, start, end }));
const office = (timezone = 'Asia/Kolkata'): WorkCalendar => ({
  mode: 'business',
  timezone,
  businessHours: every([1, 2, 3, 4, 5], '09:00', '18:00'),
});

/** The moment `minutes` later, as text in UTC. */
const add = (calendar: WorkCalendar, from: string, minutes: number) =>
  addWorkMinutes(calendar, new Date(from), minutes).toISOString();
const between = (calendar: WorkCalendar, from: string, to: string) =>
  workMinutesBetween(calendar, new Date(from), new Date(to));

describe('business hours', () => {
  it.each([
    // The example in the blueprint: 25 December 2026 is a Friday.
    ['over a weekend', '2026-12-25T16:00+05:30', 4 * HOUR, '2026-12-28T11:00+05:30'],
    ['within a day', '2026-12-24T09:30+05:30', 30, '2026-12-24T10:00+05:30'],
    ['before opening', '2026-12-24T05:00+05:30', 30, '2026-12-24T09:30+05:30'],
    ['after closing', '2026-12-24T22:00+05:30', 30, '2026-12-25T09:30+05:30'],
    ['up to closing time', '2026-12-24T17:00+05:30', HOUR, '2026-12-24T18:00+05:30'],
    ['over several weeks', '2026-12-07T09:00+05:30', 10 * 9 * HOUR, '2026-12-18T18:00+05:30'],
  ])('counts %s', (_name, from, minutes, expected) => {
    expect(add(office(), from, minutes)).toBe(new Date(expected).toISOString());
    expect(between(office(), from, expected)).toBe(minutes);
  });

  it('follows the timezone of the workspace', () => {
    // The same moment is morning in Kolkata and night in New York.
    const from = '2026-12-24T06:00:00Z';
    expect(add(office('Asia/Kolkata'), from, HOUR)).toBe('2026-12-24T07:00:00.000Z');
    expect(add(office('America/New_York'), from, HOUR)).toBe('2026-12-24T15:00:00.000Z');
  });

  it('takes breaks and days that end at midnight', () => {
    const calendar: WorkCalendar = {
      ...office('UTC'),
      businessHours: [
        { weekday: 1, start: '09:00', end: '12:00' },
        { weekday: 1, start: '13:00', end: '24:00' },
        { weekday: 2, start: '00:00', end: '02:00' },
      ],
    };
    expect(add(calendar, '2026-12-28T11:00Z', 2 * HOUR)).toBe('2026-12-28T14:00:00.000Z');
    expect(add(calendar, '2026-12-28T23:00Z', 2 * HOUR)).toBe('2026-12-29T01:00:00.000Z');
    expect(between(calendar, '2026-12-28T00:00Z', '2026-12-30T00:00Z')).toBe(16 * HOUR);
  });

  it('reaches a long target with very few hours', () => {
    const calendar = { ...office('UTC'), businessHours: every([1], '09:00', '10:00') };
    const due = addWorkMinutes(calendar, new Date('2026-01-01T00:00Z'), 43_200);
    expect(workMinutesBetween(calendar, new Date('2026-01-01T00:00Z'), due)).toBe(43_200);
  });
});

describe('when the clocks change', () => {
  // New York: 2:00 becomes 3:00 on 8 March 2026, and 2:00 becomes 1:00 on 1 November 2026.
  const night = (start: string, end: string): WorkCalendar => ({
    mode: 'business',
    timezone: 'America/New_York',
    businessHours: every([1, 2, 3, 4, 5, 6, 7], start, end),
  });

  it('keeps the opening time on the wall', () => {
    const calendar = night('09:00', '17:00');
    // 8 hours on Saturday in winter time, then Sunday in summer time.
    expect(add(calendar, '2026-03-07T14:00Z', 8 * HOUR + 30)).toBe('2026-03-08T13:30:00.000Z');
    expect(add(calendar, '2026-10-31T13:00Z', 8 * HOUR + 30)).toBe('2026-11-01T14:30:00.000Z');
  });

  it('counts the hours that really pass', () => {
    const calendar = night('00:00', '04:00');
    const spring = ['2026-03-08T05:00Z', '2026-03-09T03:00Z'] as const;
    const autumn = ['2026-11-01T04:00Z', '2026-11-02T04:00Z'] as const;
    expect(between(calendar, ...spring)).toBe(3 * HOUR);
    expect(between(calendar, ...autumn)).toBe(5 * HOUR);
    expect(add(calendar, spring[0], 3 * HOUR)).toBe('2026-03-08T08:00:00.000Z');
  });

  it('survives a period that starts at a time that does not exist', () => {
    const calendar = night('02:15', '02:45');
    expect(between(calendar, '2026-03-08T05:00Z', '2026-03-09T04:00Z')).toBe(30);
    expect(add(calendar, '2026-03-08T05:00Z', 45)).toBe('2026-03-09T06:30:00.000Z');
  });
});

it('counts day and night in calendar mode', () => {
  const calendar: WorkCalendar = { ...office(), mode: 'calendar' };
  expect(add(calendar, '2026-12-25T16:00Z', 48 * HOUR)).toBe('2026-12-27T16:00:00.000Z');
  expect(between(calendar, '2026-12-25T16:00Z', '2026-12-27T16:00Z')).toBe(48 * HOUR);
});

it('never goes back in time', () => {
  expect(add(office(), '2026-12-26T12:00Z', -5)).toBe('2026-12-26T12:00:00.000Z');
  expect(between(office(), '2026-12-26T12:00Z', '2026-12-25T12:00Z')).toBe(0);
});
