import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useShortcuts } from '../../hooks/use-shortcuts';
import { useNow } from '../../hooks/use-now';
import { formatAgo } from '../../utils/format';
import { usePolling } from '../live/live-context';
import { Deadline } from '../sla/Deadline';
import { useWorkspace } from '../workspace/workspace-context';
import { StatusBadge, UnreadBadge } from './badges';
import { useListTicketsQuery } from './ticket-api';
import { readFilters, toApiParams, VIEWS } from './ticket-filters';

/** The list that the person came from, next to the ticket. It uses the filters in the address. */
export function TicketQueue({ current }: { current: number }) {
  const { to } = useWorkspace();
  const { search } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const now = useNow();
  const filters = readFilters(params);
  const polling = usePolling();
  const { data } = useListTicketsQuery(toApiParams(filters), polling);
  const tickets = data?.data ?? [];

  const move = (step: number) => {
    const index = tickets.findIndex(({ number }) => number === current);
    const next = tickets[index === -1 ? 0 : index + step];
    if (next) void navigate({ pathname: to(`tickets/${next.number}`), search });
  };
  useShortcuts({ j: () => move(1), k: () => move(-1) });

  return (
    <>
      <div className="border-line bg-surface sticky top-0 flex h-12 items-center justify-between border-b px-4">
        <Link to={{ pathname: to('tickets'), search }} className="font-medium hover:underline">
          {VIEWS[filters.view].label}
        </Link>
        {data && <span className="text-ink-muted tabular-nums">{data.meta.total}</span>}
      </div>
      <ul className="divide-line divide-y">
        {tickets.map((ticket) => (
          <li key={ticket.id}>
            <Link
              to={{ pathname: to(`tickets/${ticket.number}`), search }}
              aria-current={ticket.number === current ? 'page' : undefined}
              className="hover:bg-canvas aria-[current]:bg-canvas aria-[current]:border-accent block border-l-3 border-transparent py-3 pr-4 pl-3.25 focus-visible:-outline-offset-2"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-ink-muted truncate text-xs">
                  #{ticket.number} · {ticket.customer.name}
                </span>
                <span className="text-ink-muted shrink-0 text-xs">
                  {formatAgo(ticket.updatedAt)}
                </span>
              </span>
              <span className="my-1.5 line-clamp-2 leading-5 font-medium">{ticket.subject}</span>
              <span className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <StatusBadge status={ticket.status} />
                  <Deadline ticket={ticket} now={now} />
                </span>
                {ticket.number !== current && <UnreadBadge count={ticket.unreadCount} />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
