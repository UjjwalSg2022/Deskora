import type { SlaClock, SlaTarget, TicketSummary } from '@deskora/shared';
import { formatSpan } from '../../utils/duration';

export const PROMISE_LABELS: Record<SlaTarget, string> = {
  first_response: 'First reply',
  resolution: 'Resolution',
};
const SHORT_LABELS: Record<SlaTarget, string> = { first_response: 'Reply', resolution: 'Solve' };

export type Urgency = 'calm' | 'soon' | 'late';

/** The server marks a breach within a minute. Until then the time itself tells the same. */
export const isBroken = (clock: SlaClock, now: number) =>
  clock.breachedAt !== null || (clock.dueAt !== null && Date.parse(clock.dueAt) <= now);

/** The one promise that matters most now, for a line in a list. */
export function nextDeadline(
  { sla, status }: Pick<TicketSummary, 'sla' | 'status'>,
  now: number,
): { text: string; urgency: Urgency } | null {
  if (!sla || status === 'resolved' || status === 'closed') return null;
  const open = [
    { target: 'first_response' as const, clock: sla.firstResponse },
    { target: 'resolution' as const, clock: sla.resolution },
  ].filter(({ clock }) => clock.state !== 'met');

  const broken = open.find(({ clock }) => isBroken(clock, now));
  if (broken) {
    const since = Date.parse(broken.clock.breachedAt ?? broken.clock.dueAt ?? '');
    const late = formatSpan(now - since);
    return { text: `${SHORT_LABELS[broken.target]} overdue by ${late}`, urgency: 'late' };
  }
  const [next] = open
    .flatMap(({ target, clock }) =>
      clock.dueAt ? [{ target, clock, dueAt: Date.parse(clock.dueAt) }] : [],
    )
    .sort((a, b) => a.dueAt - b.dueAt);
  if (!next) return null;
  const { warnAt } = next.clock;
  return {
    text: `${SHORT_LABELS[next.target]} in ${formatSpan(next.dueAt - now)}`,
    urgency: warnAt && Date.parse(warnAt) <= now ? 'soon' : 'calm',
  };
}
