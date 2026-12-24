import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type BulkTicketsInput,
  type Tag,
} from '@deskora/shared';
import { AnimatePresence, m } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Menu, MenuItem, MenuLabel } from '../../components/ui/Menu';
import { useToast } from '../../hooks/use-toast';
import { plural } from '../../utils/format';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../utils/labels';
import { TagDot } from '../taxonomy/TagChip';
import { useListTagsQuery } from '../taxonomy/taxonomy-api';
import { useActiveTeams } from '../teams/use-active-teams';
import { useWorkspace } from '../workspace/workspace-context';
import { useBulkTicketsMutation } from './ticket-api';

type Action = BulkTicketsInput['action'];
const NO_TAGS: Tag[] = [];

export function BulkBar({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const { can, workspace } = useWorkspace();
  const teams = useActiveTeams();
  const { data: tags = NO_TAGS } = useListTagsQuery();
  const [bulk, { isLoading }] = useBulkTicketsMutation();
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();

  const run = async (action: Action) => {
    const results = await bulk({ ticketIds: ids, action }).unwrap();
    const failed = results.filter(({ ok }) => !ok);
    const changed = results.length - failed.length;
    if (changed > 0) toast.success(`${plural(changed, 'ticket')} changed.`);
    if (failed.length > 0) {
      // Each ticket answers for itself. The reasons are usually the same, so say each once.
      const reasons = [...new Set(failed.map(({ error }) => error?.message))].join(' ');
      toast.error({
        code: 'VALIDATION_ERROR',
        message: `${plural(failed.length, 'ticket')} not changed. ${reasons}`,
        details: [],
      });
    }
    onDone();
  };
  const start = (action: Action) => void run(action).catch(toast.error);

  const menu = (label: string, items: ReactNode) => (
    <Menu
      trigger={
        <Button variant="secondary" size="sm" disabled={isLoading}>
          {label}
        </Button>
      }
    >
      {items}
    </Menu>
  );

  return (
    <>
      <AnimatePresence>
        {ids.length > 0 && (
          <m.div
            role="toolbar"
            aria-label="Change the selected tickets"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.15 }}
            className="border-line bg-surface rounded-card shadow-overlay sticky bottom-4 z-10 mx-auto flex w-fit max-w-full flex-wrap items-center gap-2 border p-2"
          >
            <span className="px-2 font-medium tabular-nums">{ids.length} selected</span>
            {menu(
              'Assign',
              <>
                <MenuItem
                  onSelect={() =>
                    start({ type: 'assign', assignedAgentId: workspace.membershipId })
                  }
                >
                  To me
                </MenuItem>
                <MenuItem onSelect={() => start({ type: 'assign', assignedAgentId: null })}>
                  To nobody
                </MenuItem>
                <MenuLabel>Move to a team</MenuLabel>
                {teams.map(({ id, name }) => (
                  <MenuItem key={id} onSelect={() => start({ type: 'assign', assignedTeamId: id })}>
                    {name}
                  </MenuItem>
                ))}
              </>,
            )}
            {menu(
              'Status',
              TICKET_STATUSES.map((status) => (
                <MenuItem key={status} onSelect={() => start({ type: 'status', status })}>
                  {STATUS_LABELS[status]}
                </MenuItem>
              )),
            )}
            {menu(
              'Priority',
              TICKET_PRIORITIES.map((priority) => (
                <MenuItem key={priority} onSelect={() => start({ type: 'priority', priority })}>
                  {PRIORITY_LABELS[priority]}
                </MenuItem>
              )),
            )}
            {tags.length > 0 &&
              menu(
                'Add tag',
                tags.map(({ id, name, color }) => (
                  <MenuItem key={id} onSelect={() => start({ type: 'add_tags', tagIds: [id] })}>
                    <TagDot color={color} />
                    {name}
                  </MenuItem>
                )),
              )}
            {can('tickets.delete') && (
              <Button
                variant="danger"
                size="sm"
                disabled={isLoading}
                onClick={() => setDeleting(true)}
              >
                Delete
              </Button>
            )}
          </m.div>
        )}
      </AnimatePresence>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${plural(ids.length, 'ticket')}?`}
        description="They leave every list. You can restore them from the Deleted view."
        confirmLabel="Delete"
        onConfirm={() => run({ type: 'delete' })}
      />
    </>
  );
}
