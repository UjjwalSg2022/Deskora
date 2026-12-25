import type { PortalTicketSummary } from '@deskora/shared';
import { Inbox, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Card } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { Pagination } from '../../components/ui/Pagination';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { formatAgo } from '../../utils/format';
import { StatusBadge, UnreadBadge } from '../tickets/badges';
import { portalApi, type TicketFilter } from './portal-api';
import { usePortal } from './portal-context';
import { usePortalPolling } from './portal-live';
import { PortalPage } from './PortalPage';

const VIEWS = {
  all: { label: 'All', status: undefined },
  open: { label: 'In progress', status: ['open', 'in_progress', 'pending'] },
  solved: { label: 'Solved', status: ['resolved', 'closed'] },
} satisfies Record<string, { label: string; status: TicketFilter['status'] }>;
type View = keyof typeof VIEWS;

/** Every ticket of this customer, the newest first. */
export function RequestsPage() {
  const { to } = usePortal();
  const [params, setParams] = useSearchParams();
  const asked = params.get('show') ?? '';
  const view: View = asked in VIEWS ? (asked as View) : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const {
    currentData: tickets,
    error,
    refetch,
  } = portalApi.useListTicketsQuery({ status: VIEWS[view].status, page }, usePortalPolling());
  const newRequest = (
    <Link to={to('tickets/new')} className={buttonClass()}>
      <Plus aria-hidden className="size-4" />
      New request
    </Link>
  );

  return (
    <PortalPage title="My requests" actions={newRequest}>
      <div role="group" aria-label="Show" className="mb-4 flex gap-1.5">
        {(Object.keys(VIEWS) as View[]).map((key) => (
          <Button
            key={key}
            variant="secondary"
            aria-pressed={key === view}
            className="aria-pressed:bg-ink aria-pressed:text-white"
            onClick={() => setParams(key === 'all' ? {} : { show: key })}
          >
            {VIEWS[key].label}
          </Button>
        ))}
      </div>
      <Card>
        {!tickets &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading your requests" rows={4} />
          ))}
        {tickets?.data.length === 0 && (
          <EmptyState
            icon={Inbox}
            title={view === 'all' ? 'No requests yet' : 'Nothing here'}
            description={
              view === 'all'
                ? 'When you write to the team, you can follow the answers here.'
                : 'Look under All to see every request.'
            }
          />
        )}
        <ul aria-label="Requests" className="divide-line divide-y">
          {tickets?.data.map((ticket) => (
            <li key={ticket.id}>
              <RequestRow ticket={ticket} />
            </li>
          ))}
        </ul>
      </Card>
      {tickets && (
        <Pagination
          meta={tickets.meta}
          noun="requests"
          onPage={(next) => {
            params.set('page', String(next));
            setParams(params);
          }}
        />
      )}
    </PortalPage>
  );
}

function RequestRow({ ticket }: { ticket: PortalTicketSummary }) {
  const { to } = usePortal();
  const { id, number, subject, status, unreadCount, createdAt, lastMessageAt } = ticket;
  return (
    <Link
      to={to(`tickets/${id}`)}
      className="hover:bg-canvas flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 focus-visible:-outline-offset-2"
    >
      <span className="min-w-52 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={`min-w-0 break-words ${unreadCount > 0 ? 'font-semibold' : 'font-medium'}`}
          >
            {subject}
          </span>
          <UnreadBadge count={unreadCount} />
        </span>
        <span className="text-ink-muted mt-0.5 block text-sm">
          #{number} ·{' '}
          {lastMessageAt
            ? `Last message ${formatAgo(lastMessageAt)}`
            : `Sent ${formatAgo(createdAt)}`}
        </span>
      </span>
      <StatusBadge status={status} />
    </Link>
  );
}
