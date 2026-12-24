import { CUSTOMER_STATUSES, type CustomerStatus, type ListCustomersQuery } from '@deskora/shared';
import { Contact, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Card, Page } from '../../components/shared/Page';
import { EmptyState, ErrorState } from '../../components/shared/states';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { inlineSelectClass, searchClass } from '../../components/ui/control-styles';
import { Dialog } from '../../components/ui/Dialog';
import { Pagination } from '../../components/ui/Pagination';
import { Pill } from '../../components/ui/Pill';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { cellClass, headCellClass, rowClass, tableClass } from '../../components/ui/table-styles';
import { useDebounced } from '../../hooks/use-debounced';
import { formatDate } from '../../utils/format';
import { CUSTOMER_STATUS_LABELS } from '../../utils/labels';
import { useWorkspace } from '../workspace/workspace-context';
import { useListCustomersQuery } from './customer-api';
import { CustomerForm } from './CustomerForm';

type Sort = ListCustomersQuery['sort'];
const SORTS: [Sort, string][] = [
  ['-createdAt', 'Newest first'],
  ['createdAt', 'Oldest first'],
  ['name', 'Name, A to Z'],
  ['-name', 'Name, Z to A'],
];

export function CustomersPage() {
  const { can, to, workspace } = useWorkspace();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const search = useDebounced(text.trim());
  const [status, setStatus] = useState<CustomerStatus | ''>('');
  const [sort, setSort] = useState<Sort>('-createdAt');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const { data, error, isFetching, refetch } = useListCustomersQuery({
    search: search || undefined,
    status: status || undefined,
    sort,
    page,
  });
  const filtered = search !== '' || status !== '';

  return (
    <Page
      title="Customers"
      description={
        workspace.role === 'agent' ? 'People with a ticket that you can see.' : undefined
      }
      actions={
        can('customers.write') && (
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden className="size-4" />
            New customer
          </Button>
        )
      }
    >
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search
            aria-hidden
            className="text-ink-muted pointer-events-none absolute top-2.5 left-2.5 size-4"
          />
          <input
            type="search"
            aria-label="Search customers"
            placeholder="Start of a name or email"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPage(1);
            }}
            className={searchClass}
          />
        </div>
        <select
          aria-label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as CustomerStatus | '');
            setPage(1);
          }}
          className={inlineSelectClass}
        >
          <option value="">Any status</option>
          {CUSTOMER_STATUSES.map((value) => (
            <option key={value} value={value}>
              {CUSTOMER_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
        <select
          aria-label="Sort"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value as Sort);
            setPage(1);
          }}
          className={inlineSelectClass}
        >
          {SORTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <Card>
        {!data &&
          (error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading customers" />
          ))}
        {data?.data.length === 0 && (
          <EmptyState
            icon={Contact}
            title={filtered ? 'Nobody matches' : 'No customers yet'}
            description={
              filtered
                ? 'Search looks at the start of names and emails.'
                : 'Customers appear here with their first ticket, or when you add them.'
            }
          />
        )}
        {data && data.data.length > 0 && (
          <table aria-busy={isFetching} className={tableClass}>
            <thead>
              <tr>
                <th className={headCellClass}>Name</th>
                <th className={`${headCellClass} hidden md:table-cell`}>Company</th>
                <th className={`${headCellClass} hidden sm:table-cell`}>Status</th>
                <th className={`${headCellClass} hidden md:table-cell`}>Added</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((customer) => (
                <tr key={customer.id} className={`${rowClass} hover:bg-canvas`}>
                  <td className={cellClass}>
                    <div className="flex items-center gap-3">
                      <Avatar name={customer.name} />
                      <div className="min-w-0">
                        <Link
                          to={to(`customers/${customer.id}`)}
                          className="font-medium hover:underline"
                        >
                          {customer.name}
                        </Link>
                        <p className="text-ink-muted break-all">{customer.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className={`${cellClass} hidden md:table-cell`}>
                    {customer.company ?? <span className="text-ink-muted">Not set</span>}
                  </td>
                  <td className={`${cellClass} hidden sm:table-cell`}>
                    <Pill tone={customer.status === 'blocked' ? 'danger' : 'neutral'}>
                      {CUSTOMER_STATUS_LABELS[customer.status]}
                    </Pill>
                  </td>
                  <td className={`${cellClass} text-ink-muted hidden md:table-cell`}>
                    {formatDate(customer.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {data && <Pagination meta={data.meta} noun="customers" onPage={setPage} />}

      <Dialog open={creating} onClose={() => setCreating(false)} title="New customer">
        <CustomerForm
          onCancel={() => setCreating(false)}
          onDone={(id) => {
            setCreating(false);
            // An agent sees a customer only through a ticket, so the new page would be empty.
            if (workspace.role !== 'agent') void navigate(to(`customers/${id}`));
          }}
        />
      </Dialog>
    </Page>
  );
}
