import { TICKET_PRIORITIES, type TicketDetail, type TicketPriority } from '@deskora/shared';
import type { ReactNode } from 'react';
import { selectClass } from '../../components/ui/control-styles';
import { Field } from '../../components/ui/Field';
import { useToast } from '../../hooks/use-toast';
import { formatDateTime } from '../../utils/format';
import { PRIORITY_LABELS } from '../../utils/labels';
import { TicketPromises } from '../sla/Deadline';
import { useListCategoriesQuery } from '../taxonomy/taxonomy-api';
import { useActiveTeams } from '../teams/use-active-teams';
import { useWorkspace } from '../workspace/workspace-context';
import { TagPicker } from './TagPicker';
import { useAssignTicketMutation, useUpdateTicketMutation } from './ticket-api';
import { useAssignees } from './use-assignees';

/** Every choice here is saved at once. */
export function TicketProperties({ ticket }: { ticket: TicketDetail }) {
  const { id, number, version, team, assignee, category, customer } = ticket;
  const { can } = useWorkspace();
  const toast = useToast();
  const [update, updating] = useUpdateTicketMutation();
  const [assign, assigning] = useAssignTicketMutation();
  const teams = useActiveTeams();
  const assignees = useAssignees(team.id, assignee);
  const { data: categories } = useListCategoriesQuery();

  // Two quick changes would carry the same version, so the second waits for the first.
  const busy = updating.isLoading || assigning.isLoading;
  const isClosed = ticket.status === 'closed';
  const editLocked = isClosed || busy || !can('tickets.update');
  const assignLocked = isClosed || busy || !can('tickets.assign');
  const target = { id, number };
  const save = (work: { unwrap: () => Promise<unknown> }) => void work.unwrap().catch(toast.error);

  const select = (
    label: string,
    value: string,
    locked: boolean,
    onChange: (value: string) => void,
    options: ReactNode,
  ) => (
    <Field label={label}>
      {(control) => (
        <select
          {...control}
          value={value}
          disabled={locked}
          onChange={(event) => onChange(event.target.value)}
          className={selectClass}
        >
          {options}
        </select>
      )}
    </Field>
  );
  const optionsOf = (items: { id: string; name: string }[]) =>
    items.map((item) => (
      <option key={item.id} value={item.id}>
        {item.name}
      </option>
    ));
  /** An archived team or category stays on old tickets, but nobody can choose it again. */
  const withCurrent = <T extends { id: string; name: string }>(items: T[], current: T | null) =>
    current && !items.some((item) => item.id === current.id) ? [current, ...items] : items;

  return (
    <div className="space-y-4">
      <TicketPromises ticket={ticket} />
      {select(
        'Assigned to',
        assignee?.id ?? '',
        assignLocked,
        (value) => save(assign({ ...target, input: { version, assignedAgentId: value || null } })),
        <>
          <option value="">Nobody</option>
          {assignees.map(({ id, name, presence }) => (
            <option key={id} value={id}>
              {name}
              {presence === 'online' && ' (online)'}
            </option>
          ))}
        </>,
      )}
      {select(
        'Team',
        team.id,
        assignLocked,
        (value) => save(assign({ ...target, input: { version, assignedTeamId: value } })),
        optionsOf(withCurrent<{ id: string; name: string }>(teams, team)),
      )}
      {select(
        'Priority',
        ticket.priority,
        editLocked,
        (value) =>
          save(update({ ...target, input: { version, priority: value as TicketPriority } })),
        TICKET_PRIORITIES.map((value) => (
          <option key={value} value={value}>
            {PRIORITY_LABELS[value]}
          </option>
        )),
      )}
      {select(
        'Category',
        category?.id ?? '',
        editLocked,
        (value) => save(update({ ...target, input: { version, categoryId: value || null } })),
        <>
          <option value="">No category</option>
          {optionsOf(
            withCurrent<{ id: string; name: string }>(
              categories?.filter(({ archivedAt }) => !archivedAt) ?? [],
              category,
            ),
          )}
        </>,
      )}
      <div>
        <p className="mb-1.5 font-medium">Tags</p>
        <TagPicker
          value={ticket.tags.map((tag) => tag.id)}
          disabled={isClosed || !can('tickets.update')}
          onChange={(tagIds) => save(update({ ...target, input: { version, tagIds } }))}
        />
      </div>
      <dl className="border-line space-y-3 border-t pt-4">
        {[
          ['Customer email', customer.email || 'Deleted'],
          ...(customer.company ? [['Company', customer.company]] : []),
          ['Last changed', formatDateTime(ticket.updatedAt)],
          ...(ticket.resolvedAt ? [['Resolved', formatDateTime(ticket.resolvedAt)]] : []),
          ...(ticket.closedAt ? [['Closed', formatDateTime(ticket.closedAt)]] : []),
          ...(ticket.reopenCount > 0 ? [['Reopened', `${ticket.reopenCount}×`]] : []),
        ].map(([term, value]) => (
          <div key={term}>
            <dt className="text-ink-muted">{term}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
