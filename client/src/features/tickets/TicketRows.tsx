import type { TicketSummary } from '@deskora/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Avatar } from '../../components/ui/Avatar';
import { cellClass, headCellClass, rowClass, tableClass } from '../../components/ui/table-styles';
import { useNow } from '../../hooks/use-now';
import { formatAgo, formatDateTime } from '../../utils/format';
import { Deadline } from '../sla/Deadline';
import { TagChip } from '../taxonomy/TagChip';
import { useWorkspace } from '../workspace/workspace-context';
import { PriorityLabel, StatusBadge, UnreadBadge } from './badges';

export interface TicketSelection {
  ids: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
}

interface TicketRowsProps {
  tickets: TicketSummary[];
  selection?: TicketSelection;
  /** The filters of the list, so that the ticket page can show the same queue. */
  search?: string;
  /** Replaces the link, for tickets that cannot be opened. */
  action?: (ticket: TicketSummary) => ReactNode;
  busy?: boolean;
  /** Leaves out who has the ticket, for a page with a second column. */
  compact?: boolean;
}

export function TicketRows({
  tickets,
  selection,
  search = '',
  action,
  busy,
  compact,
}: TicketRowsProps) {
  const { to } = useWorkspace();
  const now = useNow();
  if (tickets.length === 0) return null;
  return (
    <table aria-busy={busy} className={tableClass}>
      <thead>
        <tr>
          {selection && (
            <th className="w-10 pl-4">
              <input
                type="checkbox"
                aria-label="Select all tickets on this page"
                checked={tickets.every(({ id }) => selection.ids.has(id))}
                onChange={selection.onToggleAll}
                className="accent-accent block size-4"
              />
            </th>
          )}
          <th className={headCellClass}>Ticket</th>
          <th className={`${headCellClass} sm:min-w-34`}>Status</th>
          <th className={`${headCellClass} hidden min-w-28 md:table-cell`}>Priority</th>
          {!compact && <th className={`${headCellClass} hidden lg:table-cell`}>Assigned to</th>}
          <th className={`${headCellClass} hidden min-w-32 sm:table-cell`}>Changed</th>
          {action && (
            <th className={headCellClass}>
              <span className="sr-only">Actions</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {tickets.map((ticket) => {
          const title = (
            <>
              <span className="text-ink-muted mr-2 font-normal tabular-nums">#{ticket.number}</span>{' '}
              {ticket.subject}
            </>
          );
          return (
            <tr
              key={ticket.id}
              className={`${rowClass} hover:bg-canvas has-checked:bg-accent-soft transition-colors duration-100`}
            >
              {selection && (
                <td className="pl-4">
                  <input
                    type="checkbox"
                    aria-label={`Select ticket ${ticket.number}`}
                    checked={selection.ids.has(ticket.id)}
                    onChange={() => selection.onToggle(ticket.id)}
                    className="accent-accent block size-4"
                  />
                </td>
              )}
              <td className={`${cellClass} w-full max-w-0`}>
                {action ? (
                  <p className="truncate font-medium">{title}</p>
                ) : (
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      data-ticket-link
                      to={{ pathname: to(`tickets/${ticket.number}`), search }}
                      className="line-clamp-2 font-medium hover:underline md:line-clamp-1"
                    >
                      {title}
                    </Link>
                    <UnreadBadge count={ticket.unreadCount} />
                  </div>
                )}
                <p className="text-ink-muted mt-1 flex items-center gap-2 overflow-hidden">
                  <span className="truncate">{ticket.customer.name}</span>
                  {!ticket.deletedAt && <Deadline ticket={ticket} now={now} />}
                  {ticket.tags.slice(0, 3).map((tag) => (
                    <span key={tag.id} className="hidden sm:inline-flex">
                      <TagChip tag={tag} />
                    </span>
                  ))}
                  {ticket.tags.length > 3 && (
                    <span className="hidden text-xs sm:inline">+{ticket.tags.length - 3}</span>
                  )}
                </p>
              </td>
              <td className={cellClass}>
                <StatusBadge status={ticket.status} />
              </td>
              <td className={`${cellClass} hidden md:table-cell`}>
                <PriorityLabel priority={ticket.priority} />
              </td>
              {!compact && (
                <td className={`${cellClass} hidden lg:table-cell`}>
                  <div className="w-40">
                    {ticket.assignee ? (
                      <p className="flex items-center gap-2">
                        <Avatar name={ticket.assignee.name} />
                        <span className="truncate">{ticket.assignee.name}</span>
                      </p>
                    ) : (
                      <p className="text-ink-muted">Nobody yet</p>
                    )}
                    <p className="text-ink-muted mt-0.5 truncate text-xs">{ticket.team.name}</p>
                  </div>
                </td>
              )}
              <td className={`${cellClass} text-ink-muted hidden whitespace-nowrap sm:table-cell`}>
                <time dateTime={ticket.updatedAt} title={formatDateTime(ticket.updatedAt)}>
                  {formatAgo(ticket.updatedAt)}
                </time>
              </td>
              {action && <td className={cellClass}>{action(ticket)}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
