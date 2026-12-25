import { TICKET_PRIORITIES, type SlaPolicy } from '@deskora/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Page, Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Dialog } from '../../components/ui/Dialog';
import { Pill } from '../../components/ui/Pill';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useToast } from '../../hooks/use-toast';
import { formatMinutes } from '../../utils/duration';
import { PRIORITY_LABELS } from '../../utils/labels';
import { useGetWorkspaceQuery } from '../workspace/workspace-api';
import { useWorkspace } from '../workspace/workspace-context';
import { BusinessHoursForm } from './BusinessHoursForm';
import { PolicyForm } from './PolicyForm';
import {
  useDeletePolicyMutation,
  useListPoliciesQuery,
  useMakeDefaultPolicyMutation,
} from './sla-api';

export function SlaPage() {
  return (
    <Page title="SLA and hours" width="narrow">
      <Policies />
      <Hours />
    </Page>
  );
}

function Policies() {
  const { data, error, refetch } = useListPoliciesQuery();
  const [open, setOpen] = useState<SlaPolicy | 'new' | null>(null);
  const [deleting, setDeleting] = useState<SlaPolicy | null>(null);
  const [remove] = useDeletePolicyMutation();
  const close = () => setOpen(null);
  return (
    <Section
      title="Policies"
      description="How fast tickets should be answered and solved. A change counts for new tickets only."
      actions={
        <Button variant="secondary" size="sm" onClick={() => setOpen('new')}>
          <Plus aria-hidden className="size-4" />
          New policy
        </Button>
      }
    >
      {!data &&
        (error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : (
          <SkeletonRows label="Loading policies" rows={3} />
        ))}
      <ul className="divide-line divide-y">
        {data?.map((policy) => (
          <li key={policy.id} className="py-4 first:pt-0 last:pb-0">
            <Policy
              policy={policy}
              onEdit={() => setOpen(policy)}
              onDelete={() => setDeleting(policy)}
            />
          </li>
        ))}
      </ul>
      <Dialog
        open={open !== null}
        onClose={close}
        title={open === 'new' ? 'New policy' : 'Edit policy'}
      >
        {open && <PolicyForm policy={open === 'new' ? undefined : open} onDone={close} />}
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? `Delete ${deleting.name}?` : ''}
        description="Its categories use the default policy again. Tickets that exist keep their times."
        confirmLabel="Delete policy"
        onConfirm={() => remove(deleting?.id ?? '').unwrap()}
      />
    </Section>
  );
}

interface PolicyProps {
  policy: SlaPolicy;
  onEdit: () => void;
  onDelete: () => void;
}

function Policy({ policy, onEdit, onDelete }: PolicyProps) {
  const { id, name, isDefault, hoursMode, targets } = policy;
  const [makeDefault, { isLoading }] = useMakeDefaultPolicyMutation();
  const toast = useToast();
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-40 flex-1">
          <p className="flex items-center gap-2 font-medium">
            {name}
            {isDefault && <Pill tone="accent">Default</Pill>}
          </p>
          <p className="text-ink-muted">
            {hoursMode === 'business' ? 'Counts business hours' : 'Counts day and night'}
          </p>
        </div>
        {!isDefault && (
          <Button
            variant="ghost"
            size="sm"
            busy={isLoading}
            aria-label={`Make ${name} the default`}
            onClick={() =>
              void makeDefault(id)
                .unwrap()
                .then(() => toast.success(`${name} is the default now.`))
                .catch(toast.error)
            }
          >
            Make default
          </Button>
        )}
        <Button variant="secondary" size="sm" aria-label={`Edit ${name}`} onClick={onEdit}>
          Edit
        </Button>
        {!isDefault && (
          <Button variant="ghost" size="sm" aria-label={`Delete ${name}`} onClick={onDelete}>
            Delete
          </Button>
        )}
      </div>
      <table className="mt-3 w-full max-w-md text-left">
        <thead className="text-ink-muted text-xs">
          <tr>
            <th className="py-1 font-medium">Priority</th>
            <th className="py-1 font-medium">First reply</th>
            <th className="py-1 font-medium">Resolution</th>
          </tr>
        </thead>
        <tbody>
          {TICKET_PRIORITIES.toReversed().map((priority) => (
            <tr key={priority}>
              <th className="py-1 font-normal">{PRIORITY_LABELS[priority]}</th>
              <td className="py-1 tabular-nums">
                {formatMinutes(targets[priority].firstResponseMinutes)}
              </td>
              <td className="py-1 tabular-nums">
                {formatMinutes(targets[priority].resolutionMinutes)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Hours() {
  const { workspace } = useWorkspace();
  const { data, error, refetch } = useGetWorkspaceQuery(workspace.id);
  return (
    <Section
      title="Business hours"
      description={
        data
          ? `When your team works, in the timezone ${data.timezone}. The clock of a ticket stands still outside these hours.`
          : undefined
      }
    >
      {data ? (
        <BusinessHoursForm workspace={data} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Splash />
      )}
    </Section>
  );
}
