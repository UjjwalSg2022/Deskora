import type { TicketSummary } from '@deskora/shared';
import { Plus, Search, Ticket } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { Pagination } from '../../components/ui/Pagination';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useShortcuts } from '../../hooks/use-shortcuts';
import { useToast } from '../../hooks/use-toast';
import { usePolling } from '../live/live-context';
import { useWorkspace } from '../workspace/workspace-context';
import { BulkBar } from './BulkBar';
import { FilterBar } from './FilterBar';
import { useListTicketsQuery, useRestoreTicketMutation } from './ticket-api';
import {
  hasFilters,
  readFilters,
  toApiParams,
  VIEWS,
  writeFilters,
  type TicketFilters,
  type TicketView,
} from './ticket-filters';
import { TicketRows } from './TicketRows';

export function TicketsPage() {
  const { can, to } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const allowed = filters.view !== 'deleted' || can('tickets.delete');
  const safe: TicketFilters = allowed ? filters : { ...filters, view: 'active' };

  const change = (changes: Partial<TicketFilters>, replace = false) =>
    // Another filter means another list, so it starts at its first page.
    setParams(writeFilters({ ...safe, page: 1, ...changes }), { replace });

  return (
    <Page
      title="Tickets"
      actions={
        can('tickets.create') && (
          // Wide screens have this button in the navigation.
          <Link to={to('tickets/new')} className={`${buttonClass()} lg:hidden`}>
            <Plus aria-hidden className="size-4" />
            New ticket
          </Link>
        )
      }
    >
      <nav aria-label="Views" className="border-line mb-4 flex gap-4 overflow-x-auto border-b">
        {(Object.keys(VIEWS) as TicketView[])
          .filter((view) => view !== 'deleted' || can('tickets.delete'))
          .map((view) => (
            <Link
              key={view}
              to={{ search: writeFilters({ ...safe, view, status: [], page: 1 }).toString() }}
              aria-current={view === safe.view ? 'page' : undefined}
              className="text-ink-muted hover:text-ink aria-[current]:border-accent aria-[current]:text-ink -mb-px border-b-2 border-transparent pb-2.5 font-medium whitespace-nowrap focus-visible:-outline-offset-2"
            >
              {VIEWS[view].label}
            </Link>
          ))}
      </nav>
      <FilterBar filters={safe} onChange={change} />
      <TicketList filters={safe} onChange={change} />
    </Page>
  );
}

interface TicketListProps {
  filters: TicketFilters;
  onChange: (changes: Partial<TicketFilters>) => void;
}

function TicketList({ filters, onChange }: TicketListProps) {
  const polling = usePolling();
  const { data, error, isFetching, refetch } = useListTicketsQuery(toApiParams(filters), polling);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const container = useRef<HTMLDivElement>(null);
  const tickets = data?.data ?? [];
  // Only what is on the screen counts as selected, so nothing hidden is ever changed.
  const visibleSelection = new Set(tickets.map(({ id }) => id).filter((id) => selected.has(id)));

  const move = (step: number) => {
    const links = [
      ...(container.current?.querySelectorAll<HTMLElement>('[data-ticket-link]') ?? []),
    ];
    const current = links.findIndex((link) => link === document.activeElement);
    links[current === -1 ? 0 : Math.min(Math.max(current + step, 0), links.length - 1)]?.focus();
  };
  useShortcuts({ j: () => move(1), k: () => move(-1) });

  const toggle = (id: string) =>
    setSelected((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected(
      visibleSelection.size === tickets.length ? new Set() : new Set(tickets.map(({ id }) => id)),
    );
  const isDeletedView = filters.view === 'deleted';

  return (
    <div ref={container}>
      <Card>
        {!data &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading tickets" rows={8} />
          ))}
        {data && tickets.length === 0 && <NoTickets filters={filters} onChange={onChange} />}
        <TicketRows
          tickets={tickets}
          busy={isFetching}
          search={writeFilters(filters).toString()}
          selection={
            isDeletedView
              ? undefined
              : { ids: visibleSelection, onToggle: toggle, onToggleAll: toggleAll }
          }
          action={isDeletedView ? (ticket) => <RestoreButton ticket={ticket} /> : undefined}
        />
      </Card>
      {data && <Pagination meta={data.meta} noun="tickets" onPage={(page) => onChange({ page })} />}
      <BulkBar ids={[...visibleSelection]} onDone={() => setSelected(new Set())} />
    </div>
  );
}

function RestoreButton({ ticket }: { ticket: TicketSummary }) {
  const [restore, { isLoading }] = useRestoreTicketMutation();
  const toast = useToast();
  return (
    <Button
      variant="secondary"
      size="sm"
      busy={isLoading}
      aria-label={`Restore ticket ${ticket.number}`}
      onClick={() =>
        void restore(ticket.id)
          .unwrap()
          .then(() => toast.success(`Ticket #${ticket.number} is back.`))
          .catch(toast.error)
      }
    >
      Restore
    </Button>
  );
}

function NoTickets({ filters, onChange }: TicketListProps) {
  if (hasFilters(filters)) {
    return (
      <EmptyState
        icon={Search}
        title="No ticket matches"
        description="Search finds whole words in the subject and description, or a number such as #1042."
        action={
          <Button
            variant="secondary"
            onClick={() =>
              onChange({
                q: '',
                status: [],
                priority: [],
                agent: '',
                team: '',
                category: '',
                tag: '',
                from: '',
                to: '',
              })
            }
          >
            Clear filters
          </Button>
        }
      />
    );
  }
  const texts: Record<TicketView, [string, string]> = {
    active: ['Nothing to do', 'New and unfinished tickets appear here.'],
    mine: ['Nothing is assigned to you', 'Take a ticket from the Unassigned view.'],
    unassigned: ['Every ticket has an agent', 'New tickets without an agent appear here.'],
    overdue: ['Nothing is overdue', 'Tickets that miss a deadline appear here.'],
    all: ['No tickets yet', 'Create one when a customer calls or writes.'],
    deleted: ['No deleted tickets', 'Deleted tickets can be restored from here.'],
  };
  const [title, description] = texts[filters.view];
  return <EmptyState icon={Ticket} title={title} description={description} />;
}
