import type { SlaClock, SlaTarget, TicketSummary } from '@deskora/shared';
import { AlarmClock } from 'lucide-react';
import { useNow } from '../../hooks/use-now';
import { formatMinutes, formatSpan } from '../../utils/duration';
import { formatDateTime } from '../../utils/format';
import { isBroken, nextDeadline, PROMISE_LABELS, type Urgency } from './ticket-clocks';

const COLOURS: Record<Urgency, string> = {
  calm: 'text-ink-muted',
  soon: 'text-warning font-medium',
  late: 'text-danger font-medium',
};

/** "Reply in 12 min", for lists. Shows nothing when no promise is open. */
export function Deadline({ ticket, now }: { ticket: TicketSummary; now: number }) {
  const deadline = nextDeadline(ticket, now);
  if (!deadline) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 text-xs whitespace-nowrap ${COLOURS[deadline.urgency]}`}
    >
      <AlarmClock aria-hidden className="size-3.5" />
      {deadline.text}
    </span>
  );
}

/** Both promises of a ticket, for its page. */
export function TicketPromises({ ticket }: { ticket: TicketSummary }) {
  const now = useNow();
  const { sla } = ticket;
  if (!sla) return null;
  const isOver = ticket.status === 'resolved' || ticket.status === 'closed';
  return (
    <section aria-label="Service times" className="border-line space-y-3 border-b pb-4">
      <PromiseLine target="first_response" clock={sla.firstResponse} isOver={isOver} now={now} />
      <PromiseLine target="resolution" clock={sla.resolution} isOver={isOver} now={now} />
      <p className="text-ink-muted text-xs">
        Policy: {sla.policyName},{' '}
        {sla.hoursMode === 'business' ? 'business hours' : 'day and night'}
      </p>
    </section>
  );
}

interface PromiseProps {
  target: SlaTarget;
  clock: SlaClock;
  isOver: boolean;
  now: number;
}

function PromiseLine({ target, clock, isOver, now }: PromiseProps) {
  const { state, warnAt, dueAt, metAt, breachedAt, targetMinutes } = clock;
  const broken = isBroken(clock, now);
  const isSoon = warnAt !== null && Date.parse(warnAt) <= now;
  const urgency: Urgency = broken ? 'late' : isSoon ? 'soon' : 'calm';
  return (
    <div>
      <p className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{PROMISE_LABELS[target]}</span>
        <span className="text-ink-muted text-xs">within {formatMinutes(targetMinutes)}</span>
      </p>
      <p className={state === 'met' && !broken ? 'text-success' : COLOURS[urgency]}>{describe()}</p>
    </div>
  );

  function describe(): string {
    if (state === 'met' && metAt) {
      return `${broken ? 'Late' : 'Done in time'}, ${formatDateTime(metAt)}`;
    }
    if (broken) {
      const since = formatSpan(now - Date.parse(breachedAt ?? dueAt ?? ''));
      return isOver ? 'Missed' : `Overdue by ${since}`;
    }
    if (dueAt) return `Due ${formatDateTime(dueAt)}, in ${formatSpan(Date.parse(dueAt) - now)}`;
    if (isOver) return 'Ended without a reply';
    return `Paused, ${formatMinutes(clock.remainingMinutes ?? 0)} left`;
  }
}
