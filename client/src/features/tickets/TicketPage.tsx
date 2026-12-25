import type { TicketDetail, TicketStatus } from '@deskora/shared';
import { ArrowLeft, PanelRight, Pencil, SearchX } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Page, Section } from '../../components/shared/Page';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import { Stars } from '../../components/ui/Stars';
import { useShortcuts } from '../../hooks/use-shortcuts';
import { useTitle } from '../../hooks/use-title';
import { useToast } from '../../hooks/use-toast';
import { hasCode } from '../../services/api-error';
import { formatDateTime } from '../../utils/format';
import { useGetFileLinkMutation } from '../attachments/attachment-api';
import { AttachmentList } from '../attachments/AttachmentList';
import { usePolling } from '../live/live-context';
import { Conversation } from '../conversations/Conversation';
import { useWorkspace } from '../workspace/workspace-context';
import { PriorityLabel, StatusBadge } from './badges';
import { EditTicketForm } from './EditTicketForm';
import {
  useAssignTicketMutation,
  useChangeTicketStatusMutation,
  useDeleteTicketMutation,
  useGetTicketQuery,
} from './ticket-api';
import { TicketHistory } from './TicketHistory';
import { TicketProperties } from './TicketProperties';
import { TicketQueue } from './TicketQueue';

export function TicketPage() {
  const { number: text = '' } = useParams();
  const { to } = useWorkspace();
  const { search } = useLocation();
  const polling = usePolling();
  const number = /^\d{1,9}$/.test(text) ? Number(text) : null;
  const {
    currentData: ticket,
    error,
    refetch,
  } = useGetTicketQuery(number ?? 0, { ...polling, skip: number === null });
  const back = { pathname: to('tickets'), search };

  // Checked first: a ticket that moved to another team is still in memory, but no longer ours.
  if (number === null || hasCode(error, 'NOT_FOUND')) {
    return (
      <Page title="Ticket not found">
        <EmptyState
          icon={SearchX}
          title="You cannot see this ticket"
          description="It does not exist, was deleted, or belongs to a team that you are not in."
          action={<TextLink to={back}>Back to the list</TextLink>}
        />
      </Page>
    );
  }
  return (
    <div className="flex min-w-0 flex-1">
      <aside
        aria-label="Queue"
        className="border-line bg-surface sticky top-0 hidden h-dvh w-72 shrink-0 overflow-y-auto border-r xl:block"
      >
        <TicketQueue current={number} />
      </aside>
      <div className="min-w-0 flex-1">
        {ticket ? (
          <Ticket key={ticket.id} ticket={ticket} back={back} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <Splash />
        )}
      </div>
    </div>
  );
}

/** What a button says for each step. The API sends which steps are possible now. */
const STEP_LABELS: Record<TicketStatus, string> = {
  open: 'Move to open',
  in_progress: 'Start work',
  pending: 'Wait for customer',
  resolved: 'Resolve',
  closed: 'Close ticket',
};

interface TicketProps {
  ticket: TicketDetail;
  back: { pathname: string; search: string };
}

function Ticket({ ticket, back }: TicketProps) {
  const { id, number, version, status } = ticket;
  const { can, to, workspace } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const [changeStatus, changingStatus] = useChangeTicketStatusMutation();
  const [assign, assigning] = useAssignTicketMutation();
  const [remove] = useDeleteTicketMutation();
  const [getLink] = useGetFileLinkMutation();
  const [open, setOpen] = useState<'edit' | 'details' | 'close' | 'delete' | null>(null);
  const close = () => setOpen(null);
  useTitle(`#${number} ${ticket.subject}`);

  const isClosed = status === 'closed';
  const isMine = ticket.assignee?.id === workspace.membershipId;
  const busy = changingStatus.isLoading || assigning.isLoading;
  const canClaim = !isClosed && !isMine && can('tickets.assign');

  const moveTo = (next: TicketStatus) =>
    changeStatus({ id, number, input: { version, status: next } }).unwrap();
  const claim = () =>
    void assign({ id, number, input: { version, assignedAgentId: workspace.membershipId } })
      .unwrap()
      .then(() => toast.success('This ticket is yours now.'))
      .catch(toast.error);
  useShortcuts({ a: canClaim && !busy ? claim : undefined });

  const steps = can('tickets.change_status') ? ticket.allowedTransitions : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
      <Link
        to={back}
        className="text-ink-muted hover:text-ink mb-3 inline-flex items-center gap-1.5 xl:hidden"
      >
        <ArrowLeft aria-hidden className="size-4" />
        Back to the list
      </Link>
      <header className="mb-5">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-xl leading-7 font-semibold tracking-tight break-words">
            <span className="text-ink-muted mr-2 font-normal tabular-nums">#{number}</span>{' '}
            {ticket.subject}
          </h1>
          <Button
            variant="secondary"
            size="sm"
            className="lg:hidden"
            onClick={() => setOpen('details')}
          >
            <PanelRight aria-hidden className="size-4" />
            Details
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <StatusBadge status={status} />
          <PriorityLabel priority={ticket.priority} />
          <span className="text-ink-muted">
            From{' '}
            <Link
              to={to(`customers/${ticket.customer.id}`)}
              className="text-ink font-medium hover:underline"
            >
              {ticket.customer.name}
            </Link>
            , {formatDateTime(ticket.createdAt)}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {canClaim && (
            <Button size="sm" disabled={busy} onClick={claim}>
              Assign to me
            </Button>
          )}
          {steps.map((step) => (
            <Button
              key={step}
              size="sm"
              variant={step === 'resolved' && !canClaim ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() =>
                step === 'closed' ? setOpen('close') : void moveTo(step).catch(toast.error)
              }
            >
              {status === 'resolved' && step === 'open' ? 'Reopen' : STEP_LABELS[step]}
            </Button>
          ))}
          {can('tickets.delete') && (
            <Button size="sm" variant="ghost" onClick={() => setOpen('delete')}>
              Delete
            </Button>
          )}
        </div>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <Section
            title="Description"
            actions={
              !isClosed &&
              can('tickets.update') && (
                <Button variant="ghost" size="sm" onClick={() => setOpen('edit')}>
                  <Pencil aria-hidden className="size-3.5" />
                  Edit
                </Button>
              )
            }
          >
            <p className="leading-6 break-words whitespace-pre-wrap">{ticket.description}</p>
            <AttachmentList files={ticket.attachments} getLink={(id) => getLink(id).unwrap()} />
          </Section>
          {ticket.rating && (
            <Section title="Rating of the customer">
              <Stars score={ticket.rating.score} />
              {ticket.rating.comment && (
                <p className="mt-2 leading-6 break-words whitespace-pre-wrap">
                  {ticket.rating.comment}
                </p>
              )}
            </Section>
          )}
          <Conversation ticket={ticket} />
          <Section title="History">
            <TicketHistory ticketId={id} />
          </Section>
        </div>
        <aside
          aria-label="Details"
          className="border-line bg-surface rounded-card hidden border p-4 lg:block"
        >
          <TicketProperties ticket={ticket} />
        </aside>
      </div>

      <Dialog look="drawer" open={open === 'details'} onClose={close} title="Details">
        <TicketProperties ticket={ticket} />
      </Dialog>
      <Dialog open={open === 'edit'} onClose={close} title={`Edit ticket #${number}`}>
        <EditTicketForm ticket={ticket} onDone={close} />
      </Dialog>
      <ConfirmDialog
        open={open === 'close'}
        onClose={close}
        title={`Close ticket #${number}?`}
        description="A closed ticket is final. It cannot be changed or opened again."
        confirmLabel="Close ticket"
        onConfirm={() => moveTo('closed')}
      />
      <ConfirmDialog
        open={open === 'delete'}
        onClose={close}
        title={`Delete ticket #${number}?`}
        description="It leaves every list. You can restore it from the Deleted view."
        confirmLabel="Delete ticket"
        onConfirm={async () => {
          await remove(id).unwrap();
          toast.success(`Ticket #${number} deleted.`);
          await navigate(back, { replace: true });
        }}
      />
    </div>
  );
}
