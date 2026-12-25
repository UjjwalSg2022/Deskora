import type { TicketPriority } from '@deskora/shared';
import { describe, expect, it } from 'vitest';
import {
  advanceSla,
  startSla,
  type PolicySnapshot,
  type StoredSla,
  type TicketFacts,
} from '../src/modules/sla/sla-clock';
import type { WorkCalendar } from '../src/modules/sla/work-time';

const START = Date.parse('2026-12-21T09:00:00Z');
const at = (minutes: number) => new Date(START + minutes * 60_000);
const calendar: WorkCalendar = { mode: 'calendar', timezone: 'UTC', businessHours: [] };

const target = (firstResponseMinutes: number, resolutionMinutes: number) => ({
  firstResponseMinutes,
  resolutionMinutes,
});
const policy: PolicySnapshot = {
  name: 'Standard',
  hoursMode: 'calendar',
  targets: {
    urgent: target(10, 50),
    high: target(50, 200),
    medium: target(100, 1_000),
    low: target(200, 2_000),
  },
  escalation: { notifyTeamLead: true, notifyAdmins: true, raisePriority: false },
};

/** One ticket whose time moves only when the test says so. */
function ticket() {
  let sla: StoredSla = startSla(policy, 'medium', calendar, at(0));
  const facts: TicketFacts = { status: 'open', deleted: false, firstRespondedAt: null };
  return {
    now: () => sla,
    set(minute: number, changes: Partial<TicketFacts> = {}, priority?: TicketPriority) {
      Object.assign(facts, changes);
      const result = advanceSla(sla, facts, calendar, at(minute), priority);
      sla = result.sla;
      return result.news.map(({ kind, target: which }) => `${kind} ${which}`);
    },
  };
}

it('starts both clocks and knows when to look again', () => {
  const sla = ticket().now();
  expect(sla.firstResponse).toMatchObject({ runningSince: at(0), warnAt: at(80), dueAt: at(100) });
  expect(sla.resolution).toMatchObject({ warnAt: at(800), dueAt: at(1_000) });
  expect(sla.nextCheckAt).toEqual(at(80));
  expect(sla.dueRank).toBe(-at(100).getTime());
});

describe('passing time', () => {
  it('warns once, breaches once, and then waits for the other clock', () => {
    const t = ticket();
    expect(t.set(79)).toEqual([]);
    expect(t.set(80)).toEqual(['warning first_response']);
    expect(t.now().nextCheckAt).toEqual(at(100));
    expect(t.set(81)).toEqual([]);
    expect(t.set(101)).toEqual(['breach first_response']);
    // The moment it was due, not the moment the job looked.
    expect(t.now().firstResponse.breachedAt).toEqual(at(100));
    expect(t.set(102)).toEqual([]);
    expect(t.now().nextCheckAt).toEqual(at(800));
    // It is still the most urgent ticket.
    expect(t.now().dueRank).toBe(-at(100).getTime());
  });

  it('reports only the breach after a long outage', () => {
    const t = ticket();
    expect(t.set(5_000)).toEqual(['breach first_response', 'breach resolution']);
    expect(t.now().nextCheckAt).toBeNull();
  });
});

describe('the first answer', () => {
  it('in time meets the target, and only the resolution goes on', () => {
    const t = ticket();
    expect(t.set(30, { firstRespondedAt: at(30) })).toEqual([]);
    expect(t.now().firstResponse).toMatchObject({ metAt: at(30), breachedAt: null, dueAt: null });
    expect(t.now().nextCheckAt).toEqual(at(800));
  });

  it('that comes too late is still recorded as a breach', () => {
    const t = ticket();
    expect(t.set(120, { firstRespondedAt: at(120) })).toEqual(['breach first_response']);
    expect(t.now().firstResponse).toMatchObject({ metAt: at(120), breachedAt: at(100) });
  });
});

describe('Pending', () => {
  it('stops both clocks, and the used time stays used', () => {
    const t = ticket();
    t.set(60, { status: 'pending' });
    expect(t.now()).toMatchObject({ nextCheckAt: null, dueRank: null });
    expect(t.now().firstResponse).toMatchObject({ consumedMinutes: 60, dueAt: null });
    expect(t.set(900)).toEqual([]);
    t.set(1_000, { status: 'open' });
    expect(t.now().firstResponse.dueAt).toEqual(at(1_040));
    expect(t.now().resolution.dueAt).toEqual(at(1_940));
  });

  it('does not hide a breach that happened just before', () => {
    const t = ticket();
    expect(t.set(110, { status: 'pending' })).toEqual(['breach first_response']);
  });
});

describe('the end of a ticket', () => {
  it('meets the resolution and stops a missing first answer', () => {
    const t = ticket();
    t.set(50, { status: 'resolved' });
    expect(t.now().resolution).toMatchObject({ metAt: at(50), dueAt: null });
    expect(t.now().firstResponse).toMatchObject({ metAt: null, dueAt: null, consumedMinutes: 50 });
    expect(t.now().nextCheckAt).toBeNull();
    // Closing later does not move the moment.
    t.set(500, { status: 'closed' });
    expect(t.now().resolution.metAt).toEqual(at(50));
  });

  it('is undone by reopening, which goes on from the used time', () => {
    const t = ticket();
    t.set(50, { status: 'resolved' });
    t.set(5_000, { status: 'open' });
    expect(t.now().resolution).toMatchObject({ metAt: null, dueAt: at(5_950) });
    expect(t.now().firstResponse.dueAt).toEqual(at(5_050));
  });

  it('keeps a breach after reopening and reports it once', () => {
    const t = ticket();
    t.set(10, { firstRespondedAt: at(10) });
    expect(t.set(1_200, { status: 'resolved' })).toEqual(['breach resolution']);
    expect(t.set(2_000, { status: 'open' })).toEqual([]);
    expect(t.set(9_000)).toEqual([]);
    expect(t.now().resolution.breachedAt).toEqual(at(1_000));
  });

  it('comes also with deleting, and restoring starts the clocks again', () => {
    const t = ticket();
    t.set(40, { deleted: true });
    expect(t.set(4_000)).toEqual([]);
    t.set(5_000, { deleted: false });
    expect(t.now().firstResponse.dueAt).toEqual(at(5_060));
  });
});

describe('another priority', () => {
  it('changes the targets and keeps the used time', () => {
    const t = ticket();
    t.set(20, {}, 'high');
    expect(t.now().firstResponse).toMatchObject({ targetMinutes: 50, dueAt: at(50) });
    expect(t.now().resolution.dueAt).toEqual(at(200));
  });

  it('can be a breach at once', () => {
    const t = ticket();
    t.set(20, {}, 'urgent');
    expect(t.set(20)).toEqual(['breach first_response']);
    expect(t.now().firstResponse.breachedAt).toEqual(at(20));
  });

  it('with more time can warn a second time', () => {
    const t = ticket();
    expect(t.set(85)).toEqual(['warning first_response']);
    t.set(90, {}, 'low');
    expect(t.now().nextCheckAt).toEqual(at(160));
    expect(t.set(160)).toEqual(['warning first_response']);
  });

  it('leaves a promise alone that was already kept', () => {
    const t = ticket();
    t.set(30, { firstRespondedAt: at(30) });
    t.set(40, {}, 'urgent');
    expect(t.now().firstResponse.targetMinutes).toBe(100);
    expect(t.now().resolution.targetMinutes).toBe(50);
  });

  it('counts while the clocks are stopped too', () => {
    const t = ticket();
    t.set(20, { status: 'pending' });
    t.set(30, {}, 'high');
    expect(t.now().firstResponse).toMatchObject({ targetMinutes: 50, dueAt: null });
    t.set(100, { status: 'open' });
    expect(t.now().firstResponse.dueAt).toEqual(at(130));
  });
});

it('gives the same result when it runs twice', () => {
  const t = ticket();
  t.set(90);
  const once = t.now();
  expect(t.set(90)).toEqual([]);
  expect(t.now()).toEqual(once);
});
