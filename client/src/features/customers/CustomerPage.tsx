import { TICKET_STATUSES } from '@deskora/shared';
import { ArrowLeft, Plus, Ticket } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Card, Page, Section } from '../../components/shared/Page';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import { Pagination } from '../../components/ui/Pagination';
import { Pill } from '../../components/ui/Pill';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useToast } from '../../hooks/use-toast';
import { formatDate } from '../../utils/format';
import { CUSTOMER_STATUS_LABELS } from '../../utils/labels';
import { useListTicketsQuery } from '../tickets/ticket-api';
import { StatusBadge } from '../tickets/badges';
import { TicketRows } from '../tickets/TicketRows';
import { useWorkspace } from '../workspace/workspace-context';
import {
  useBlockCustomerMutation,
  useDeleteCustomerMutation,
  useGetCustomerQuery,
  useUnblockCustomerMutation,
} from './customer-api';
import { CustomerForm } from './CustomerForm';

export function CustomerPage() {
  const { customerId = '' } = useParams();
  const { can, to } = useWorkspace();
  const { currentData: customer, error, refetch } = useGetCustomerQuery(customerId);
  const [open, setOpen] = useState<'edit' | 'block' | 'delete' | null>(null);
  const [block] = useBlockCustomerMutation();
  const [unblock] = useUnblockCustomerMutation();
  const [remove] = useDeleteCustomerMutation();
  const toast = useToast();
  const close = () => setOpen(null);

  if (!customer) {
    return (
      <Page title="Customer">
        {error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />}
      </Page>
    );
  }
  const { id, name, status } = customer;
  const isDeleted = status === 'anonymised';

  return (
    <Page
      title={name}
      actions={
        !isDeleted && (
          <>
            {can('customers.write') && (
              <Button variant="secondary" onClick={() => setOpen('edit')}>
                Edit
              </Button>
            )}
            {status === 'active' && can('tickets.create') && (
              <Link
                to={to('tickets/new')}
                state={{ customer: { id, name } }}
                className={buttonClass()}
              >
                <Plus aria-hidden className="size-4" />
                New ticket
              </Link>
            )}
          </>
        )
      }
    >
      <Link
        to={to('customers')}
        className="text-ink-muted hover:text-ink mb-4 inline-flex items-center gap-1.5"
      >
        <ArrowLeft aria-hidden className="size-4" />
        All customers
      </Link>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <CustomerTickets customerId={id} />
        <div>
          <Section title="Details">
            <dl className="space-y-3">
              {[
                ['Email', customer.email],
                ['Phone', customer.phone ?? 'Not set'],
                ['Company', customer.company ?? 'Not set'],
                ['Added', formatDate(customer.createdAt)],
              ].map(([term, value]) => (
                <div key={term}>
                  <dt className="text-ink-muted">{term}</dt>
                  <dd className="break-words">{value}</dd>
                </div>
              ))}
              {status !== 'active' && (
                <div>
                  <dt className="text-ink-muted mb-1">Status</dt>
                  <dd>
                    <Pill tone="danger">{CUSTOMER_STATUS_LABELS[status]}</Pill>
                  </dd>
                </div>
              )}
            </dl>
          </Section>
          <Section title="Tickets by status">
            <ul className="space-y-2">
              {TICKET_STATUSES.map((value) => (
                <li key={value} className="flex items-center justify-between">
                  <StatusBadge status={value} />
                  <span className="tabular-nums">{customer.ticketCounts[value]}</span>
                </li>
              ))}
            </ul>
          </Section>
          {!isDeleted && (can('customers.block') || can('customers.delete')) && (
            <Section title="Access and data">
              <div className="flex flex-wrap gap-2">
                {status === 'active' ? (
                  <Button variant="secondary" size="sm" onClick={() => setOpen('block')}>
                    Block
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void unblock(id).unwrap().catch(toast.error)}
                  >
                    Unblock
                  </Button>
                )}
                <Button variant="danger" size="sm" onClick={() => setOpen('delete')}>
                  Delete personal data
                </Button>
              </div>
            </Section>
          )}
        </div>
      </div>

      <Dialog open={open === 'edit'} onClose={close} title="Edit customer">
        <CustomerForm customer={customer} onCancel={close} onDone={close} />
      </Dialog>
      <ConfirmDialog
        open={open === 'block'}
        onClose={close}
        title={`Block ${name}?`}
        description="No new tickets can be created for them. Their existing tickets stay."
        confirmLabel="Block customer"
        onConfirm={() => block({ id }).unwrap()}
      />
      <ConfirmDialog
        open={open === 'delete'}
        onClose={close}
        title={`Delete the data of ${name}?`}
        description="Name, email, phone and company are erased for good. Their tickets stay, without a name."
        confirmLabel="Delete personal data"
        onConfirm={() => remove(id).unwrap()}
      />
    </Page>
  );
}

function CustomerTickets({ customerId }: { customerId: string }) {
  const [page, setPage] = useState(1);
  const { data, error, refetch } = useListTicketsQuery({ customerId, page });
  return (
    <section aria-label="Tickets">
      <Card>
        {!data &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading tickets" rows={3} />
          ))}
        {data?.data.length === 0 && (
          <EmptyState
            icon={Ticket}
            title="No tickets"
            description="This customer has no tickets that you can see."
          />
        )}
        {data && <TicketRows compact tickets={data.data} />}
      </Card>
      {data && <Pagination meta={data.meta} noun="tickets" onPage={setPage} />}
    </section>
  );
}
