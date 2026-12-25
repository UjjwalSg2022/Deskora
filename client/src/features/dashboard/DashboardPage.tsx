import { TICKET_STATUSES, UNRESOLVED_STATUSES } from '@deskora/shared';
import { Inbox, Plus, Ticket, UserPlus } from 'lucide-react';
import { Link } from 'react-router';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { buttonClass } from '../../components/ui/button-styles';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { STATUS_LABELS } from '../../utils/labels';
import { useGetTicketCountsQuery, useListTicketsQuery } from '../tickets/ticket-api';
import { toApiParams, readFilters, type TicketView } from '../tickets/ticket-filters';
import { TicketRows } from '../tickets/TicketRows';
import { usePolling } from '../live/live-context';
import { LastDays } from './LastDays';
import { useWorkspace } from '../workspace/workspace-context';

export function DashboardPage() {
  const { workspace } = useWorkspace();
  const polling = usePolling();
  const { data: counts, error, refetch } = useGetTicketCountsQuery(undefined, polling);
  const total = counts && Object.values(counts.byStatus).reduce((sum, count) => sum + count, 0);

  return (
    <Page
      title="Dashboard"
      description={
        workspace.role === 'agent'
          ? 'Your tickets and those of your teams.'
          : `All tickets of ${workspace.name}.`
      }
    >
      {!counts &&
        (error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />)}
      {total === 0 && <FirstSteps />}
      {counts && total !== 0 && (
        <>
          <section
            aria-label="Tickets that need work"
            className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <Tile
              label="Assigned to you"
              value={counts.mine}
              search="?view=mine"
              note="Not finished yet"
            />
            <Tile
              label="Without an agent"
              value={counts.unassigned}
              search="?view=unassigned"
              note="Waiting for someone to take them"
            />
            <Tile
              label="Overdue"
              value={counts.overdue}
              search="?view=overdue"
              note="A deadline was missed"
            />
            <Tile
              label="Active"
              value={UNRESOLVED_STATUSES.reduce((sum, key) => sum + counts.byStatus[key], 0)}
              search=""
              note="Open, in progress or pending"
            />
          </section>
          <section aria-label="Tickets by status" className="mb-7">
            <Card>
              <ul className="divide-line grid grid-cols-2 divide-x sm:grid-cols-5">
                {TICKET_STATUSES.map((status) => (
                  <li key={status}>
                    <CountLink
                      label={STATUS_LABELS[status]}
                      value={counts.byStatus[status]}
                      search={`?view=all&status=${status}`}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          </section>
          <LastDays />
          <ShortList
            title="Waiting for an agent"
            view="unassigned"
            empty="Every active ticket has an agent."
          />
          <ShortList
            title="Your tickets"
            view="mine"
            empty="Nothing is assigned to you right now."
          />
        </>
      )}
    </Page>
  );
}

interface CountProps {
  label: string;
  value: number;
  search: string;
}

function Tile({ label, value, search, note }: CountProps & { note: string }) {
  const { to } = useWorkspace();
  return (
    <Link
      to={{ pathname: to('tickets'), search }}
      className="border-line bg-surface rounded-card hover:border-line-strong block border p-4 transition-colors duration-150"
    >
      <span className="text-ink-muted font-medium">{label}</span>
      <span className="mt-1 block text-3xl font-semibold tracking-tight">{value}</span>
      <span className="text-ink-muted mt-1 block text-xs">{note}</span>
    </Link>
  );
}

function CountLink({ label, value, search }: CountProps) {
  const { to } = useWorkspace();
  return (
    <Link
      to={{ pathname: to('tickets'), search }}
      className="hover:bg-canvas flex items-baseline justify-between gap-2 px-4 py-3 focus-visible:-outline-offset-2"
    >
      <span className="text-ink-muted">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </Link>
  );
}

/** The most urgent tickets of a view, with a link to all of them. */
function ShortList({ title, view, empty }: { title: string; view: TicketView; empty: string }) {
  const { to } = useWorkspace();
  const polling = usePolling();
  const search = `?view=${view}&sort=-priorityRank`;
  const { data, error, refetch } = useListTicketsQuery(
    { ...toApiParams(readFilters(new URLSearchParams(search))), limit: 5 },
    polling,
  );
  return (
    <section aria-label={title} className="mb-7">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {data && data.meta.total > data.data.length && (
          <TextLink to={{ pathname: to('tickets'), search }}>See all {data.meta.total}</TextLink>
        )}
      </div>
      <Card>
        {!data &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label={`Loading ${title.toLowerCase()}`} rows={3} />
          ))}
        {data?.data.length === 0 && <p className="text-ink-muted px-4 py-5">{empty}</p>}
        {data && <TicketRows tickets={data.data} search={search} />}
      </Card>
    </section>
  );
}

function FirstSteps() {
  const { can, to } = useWorkspace();
  if (!can('members.invite')) {
    return (
      <Card>
        <EmptyState
          icon={Inbox}
          title="Your queue is empty"
          description="New tickets for your teams appear here."
        />
      </Card>
    );
  }
  return (
    <Card>
      <EmptyState
        icon={Ticket}
        title="Your workspace is ready"
        description="Log the first ticket for a customer, or invite the people who will answer them."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to={to('tickets/new')} className={buttonClass()}>
              <Plus aria-hidden className="size-4" />
              New ticket
            </Link>
            <Link to={to('settings/members')} className={buttonClass({ variant: 'secondary' })}>
              <UserPlus aria-hidden className="size-4" />
              Invite people
            </Link>
          </div>
        }
      />
    </Card>
  );
}
