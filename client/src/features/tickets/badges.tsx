import type { TicketPriority, TicketStatus } from '@deskora/shared';
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleDot,
  CirclePause,
  CirclePlay,
  Lock,
  Minus,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { Pill, type PillTone } from '../../components/ui/Pill';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../utils/labels';

const STATUS_LOOKS: Record<TicketStatus, [PillTone, LucideIcon]> = {
  open: ['info', CircleDot],
  in_progress: ['accent', CirclePlay],
  pending: ['warning', CirclePause],
  resolved: ['success', CircleCheck],
  closed: ['neutral', Lock],
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  const [tone, Icon] = STATUS_LOOKS[status];
  return (
    <Pill tone={tone}>
      <Icon aria-hidden className="size-3.5" />
      {STATUS_LABELS[status]}
    </Pill>
  );
}

const PRIORITY_LOOKS: Record<TicketPriority, [string, LucideIcon]> = {
  low: ['text-ink-muted', ArrowDown],
  medium: ['text-ink-muted', Minus],
  high: ['text-warning', ArrowUp],
  urgent: ['text-danger font-medium', TriangleAlert],
};

export function PriorityLabel({ priority }: { priority: TicketPriority }) {
  const [className, Icon] = PRIORITY_LOOKS[priority];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${className}`}>
      <Icon aria-hidden className="size-4" />
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

/** Messages that this person has not seen yet. Shows nothing when there are none. */
export function UnreadBadge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="bg-accent inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold text-white tabular-nums">
      {count > 99 ? '99+' : count}
      <span className="sr-only"> unread {count === 1 ? 'message' : 'messages'}</span>
    </span>
  );
}
