import {
  SLA_TARGETS,
  SLA_WARNING_SHARE,
  type SlaEscalation,
  type SlaHoursMode,
  type SlaTarget,
  type SlaTargets,
  type TicketPriority,
  type TicketStatus,
} from '@deskora/shared';
import { addWorkMinutes, workMinutesBetween, type WorkCalendar } from './work-time';

/** One promise. `runningSince`, `warnAt` and `dueAt` are empty while it is stopped. */
export interface StoredClock {
  targetMinutes: number;
  /** Working minutes that were used before the clock last started. */
  consumedMinutes: number;
  runningSince: Date | null;
  warnAt: Date | null;
  dueAt: Date | null;
  warnedAt: Date | null;
  breachedAt: Date | null;
  metAt: Date | null;
}

/** The policy as it was when the ticket was created. */
export interface PolicySnapshot {
  name: string;
  hoursMode: SlaHoursMode;
  targets: SlaTargets;
  escalation: SlaEscalation;
}

export interface StoredSla {
  policySnapshot: PolicySnapshot;
  firstResponse: StoredClock;
  resolution: StoredClock;
  /** The next moment that needs attention. The sweeper looks for this field only. */
  nextCheckAt: Date | null;
  /**
   * The next deadline as a negative number. In descending order the most urgent ticket is
   * then first, and tickets without a deadline are last instead of first.
   */
  dueRank: number | null;
  /** When the priority was raised, which happens only once. */
  escalatedAt: Date | null;
}

/** Everything about a ticket that decides whether its clocks run. */
export interface TicketFacts {
  status: TicketStatus;
  deleted: boolean;
  firstRespondedAt: Date | null;
}

export interface SlaNews {
  kind: 'warning' | 'breach';
  target: SlaTarget;
  /** The moment that was reached. */
  at: Date;
}

const FIELD_OF = { first_response: 'firstResponse', resolution: 'resolution' } as const;
const MINUTES_OF = {
  first_response: 'firstResponseMinutes',
  resolution: 'resolutionMinutes',
} as const;

const newClock = (targetMinutes: number): StoredClock => ({
  targetMinutes,
  consumedMinutes: 0,
  runningSince: null,
  warnAt: null,
  dueAt: null,
  warnedAt: null,
  breachedAt: null,
  metAt: null,
});

function run(clock: StoredClock, calendar: WorkCalendar, now: Date): StoredClock {
  if (clock.runningSince) return { ...clock, metAt: null };
  const { targetMinutes, consumedMinutes } = clock;
  const after = (minutes: number) => addWorkMinutes(calendar, now, minutes - consumedMinutes);
  return {
    ...clock,
    metAt: null,
    runningSince: now,
    warnAt: after(targetMinutes * SLA_WARNING_SHARE),
    dueAt: after(targetMinutes),
  };
}

function stop(clock: StoredClock, calendar: WorkCalendar, now: Date): StoredClock {
  if (!clock.runningSince) return clock;
  const used = workMinutesBetween(calendar, clock.runningSince, now);
  return {
    ...clock,
    consumedMinutes: clock.consumedMinutes + used,
    runningSince: null,
    warnAt: null,
    dueAt: null,
  };
}

/** Notes what has already happened. A breach is recorded once and never taken back. */
function settle(clock: StoredClock, target: SlaTarget, now: Date): [StoredClock, SlaNews[]] {
  const { warnAt, dueAt } = clock;
  if (dueAt && dueAt <= now && !clock.breachedAt) {
    // After an outage both moments can be over. Then the warning is no longer useful.
    const settled = { ...clock, warnedAt: clock.warnedAt ?? now, breachedAt: dueAt };
    return [settled, [{ kind: 'breach', target, at: dueAt }]];
  }
  if (warnAt && warnAt <= now && !clock.warnedAt && !clock.breachedAt) {
    return [{ ...clock, warnedAt: now }, [{ kind: 'warning', target, at: warnAt }]];
  }
  return [clock, []];
}

/** A new target keeps the minutes that were used. */
function retarget(
  clock: StoredClock,
  targetMinutes: number,
  calendar: WorkCalendar,
  now: Date,
): StoredClock {
  if (clock.metAt || clock.targetMinutes === targetMinutes) return clock;
  const stopped = { ...stop(clock, calendar, now), targetMinutes };
  // With more time than before, there can be a new reason to warn.
  const isEarly = stopped.consumedMinutes < targetMinutes * SLA_WARNING_SHARE;
  return { ...stopped, ...(isEarly && !clock.breachedAt && { warnedAt: null }) };
}

const isRunning = ({ status, deleted }: TicketFacts) =>
  !deleted && (status === 'open' || status === 'in_progress');

/** When this promise was kept, or null. */
function metAt(target: SlaTarget, facts: TicketFacts, clock: StoredClock, now: Date): Date | null {
  if (target === 'first_response') return facts.firstRespondedAt;
  const isDone = facts.status === 'resolved' || facts.status === 'closed';
  return isDone ? (clock.metAt ?? now) : null;
}

const earliest = (dates: (Date | null)[]): Date | null =>
  dates.reduce((first, date) => (date && (!first || date < first) ? date : first), null);

function withDeadlines(sla: StoredSla): StoredSla {
  const clocks = [sla.firstResponse, sla.resolution];
  const deadline = earliest(
    clocks.map((clock) => clock.dueAt && (clock.breachedAt ?? clock.dueAt)),
  );
  return {
    ...sla,
    nextCheckAt: earliest(
      clocks.flatMap((clock) =>
        clock.breachedAt ? [] : [clock.warnedAt ? null : clock.warnAt, clock.dueAt],
      ),
    ),
    dueRank: deadline && -deadline.getTime(),
  };
}

export function startSla(
  policySnapshot: PolicySnapshot,
  priority: TicketPriority,
  calendar: WorkCalendar,
  now: Date,
): StoredSla {
  const target = policySnapshot.targets[priority];
  return withDeadlines({
    policySnapshot,
    firstResponse: run(newClock(target.firstResponseMinutes), calendar, now),
    resolution: run(newClock(target.resolutionMinutes), calendar, now),
    nextCheckAt: null,
    dueRank: null,
    escalatedAt: null,
  });
}

/**
 * Brings the clocks in line with the ticket. It starts from what the ticket is and not from
 * what happened to it, so it can run twice, or late, and still gives the same result.
 *
 * `priority` is given only when a person chose another one. When Deskora raises it after a
 * breach, the targets stay. Otherwise one breach would cause the next.
 */
export function advanceSla(
  sla: StoredSla,
  facts: TicketFacts,
  calendar: WorkCalendar,
  now: Date,
  priority?: TicketPriority,
): { sla: StoredSla; news: SlaNews[] } {
  const news: SlaNews[] = [];
  const next = { ...sla };
  for (const target of SLA_TARGETS) {
    const field = FIELD_OF[target];
    // First what happened until now. So an answer that comes too late still counts as late.
    const [settled, happened] = settle(sla[field], target, now);
    news.push(...happened);
    let clock = settled;
    if (priority) {
      const minutes = sla.policySnapshot.targets[priority][MINUTES_OF[target]];
      clock = retarget(clock, minutes, calendar, now);
    }
    const met = metAt(target, facts, clock, now);
    if (met) clock = { ...stop(clock, calendar, now), metAt: met };
    else if (isRunning(facts)) clock = run(clock, calendar, now);
    else clock = { ...stop(clock, calendar, now), metAt: null };
    next[field] = clock;
  }
  return { sla: withDeadlines(next), news };
}
