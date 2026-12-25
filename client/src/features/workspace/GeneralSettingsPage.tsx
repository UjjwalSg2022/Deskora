import {
  deleteWorkspaceSchema,
  transferOwnershipSchema,
  updateWorkspaceSchema,
  type Workspace,
} from '@deskora/shared';
import { useState } from 'react';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Page, Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { TimezoneField } from '../../components/shared/TimezoneField';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { PasswordField, SelectField, TextField } from '../../components/ui/Field';
import { Pill } from '../../components/ui/Pill';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { useListMembersQuery } from '../members/member-api';
import {
  useDeleteWorkspaceMutation,
  useGetWorkspaceQuery,
  useTransferOwnershipMutation,
  useUpdateWorkspaceMutation,
} from './workspace-api';
import { useWorkspace } from './workspace-context';

const detailsSchema = z.strictObject({
  name: updateWorkspaceSchema.shape.name.unwrap(),
  timezone: updateWorkspaceSchema.shape.timezone.unwrap(),
});

const settings = updateWorkspaceSchema.shape.settings.unwrap().shape;
const rulesSchema = z.strictObject({
  autoCloseDays: settings.autoCloseDays.unwrap(),
  adminsCanManageSla: settings.adminsCanManageSla.unwrap(),
});

export function GeneralSettingsPage() {
  const { workspace } = useWorkspace();
  const { data, error, refetch } = useGetWorkspaceQuery(workspace.id);
  const [open, setOpen] = useState<'transfer' | 'delete' | null>(null);
  const close = () => setOpen(null);

  return (
    <Page title="General" width="narrow">
      {!data && (error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />)}
      {data && (
        <>
          <Details key={data.id} workspace={data} />
          <Rules key={`rules-${data.id}`} workspace={data} />
          <PortalSettings workspace={data} />
          <Section
            title="Ownership"
            description="A workspace has one owner. After a transfer you become an admin."
          >
            <Button variant="secondary" onClick={() => setOpen('transfer')}>
              Transfer ownership
            </Button>
          </Section>
          <Section
            title="Delete workspace"
            description="Closes the workspace for everyone at once. You can restore it for 30 days."
          >
            <Button variant="danger" onClick={() => setOpen('delete')}>
              Delete workspace
            </Button>
          </Section>
          <Dialog
            open={open === 'transfer'}
            onClose={close}
            title="Transfer ownership"
            description="Only the new owner can give it back to you."
          >
            <TransferForm workspaceId={data.id} onDone={close} />
          </Dialog>
          <Dialog
            open={open === 'delete'}
            onClose={close}
            title={`Delete ${data.name}?`}
            description="Nobody can open it any more, except you to restore it."
          >
            <DeleteForm workspace={data} onDone={close} />
          </Dialog>
        </>
      )}
    </Page>
  );
}

function Details({ workspace }: { workspace: Workspace }) {
  const [update] = useUpdateWorkspaceMutation();
  const toast = useToast();
  const { register, errors, formProps } = useApiForm(detailsSchema, {
    defaultValues: { name: workspace.name, timezone: workspace.timezone },
    onSubmit: async (values) => {
      await update({ workspaceId: workspace.id, ...values }).unwrap();
      toast.success('Workspace saved.');
    },
  });
  return (
    <Section title="Details">
      <Form {...formProps} submitLabel="Save">
        <TextField label="Name" error={errors.name?.message} {...register('name')} />
        <TextField
          label="Address"
          value={workspace.slug}
          hint="The address cannot be changed, because links depend on it."
          disabled
          readOnly
        />
        <TimezoneField
          label="Timezone"
          error={errors.timezone?.message}
          {...register('timezone')}
        />
      </Form>
    </Section>
  );
}

function Rules({ workspace }: { workspace: Workspace }) {
  const [update] = useUpdateWorkspaceMutation();
  const toast = useToast();
  const { autoCloseDays, adminsCanManageSla } = workspace.settings;
  const { register, errors, formProps } = useApiForm(rulesSchema, {
    defaultValues: { autoCloseDays, adminsCanManageSla },
    onSubmit: async (values) => {
      await update({ workspaceId: workspace.id, settings: values }).unwrap();
      toast.success('Rules saved.');
    },
  });
  return (
    <Section title="Rules">
      <Form {...formProps} submitLabel="Save rules">
        <TextField
          label="Close solved tickets after (days)"
          type="number"
          min={1}
          max={30}
          hint="Until then the ticket can be opened again. A change counts for tickets that are solved from now on."
          error={errors.autoCloseDays?.message}
          {...register('autoCloseDays', { valueAsNumber: true })}
        />
        <label className="flex min-h-8 cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            className="accent-accent size-4"
            {...register('adminsCanManageSla')}
          />
          Admins can change SLA policies and business hours
        </label>
      </Form>
    </Section>
  );
}

function PortalSettings({ workspace }: { workspace: Workspace }) {
  const [update, { isLoading }] = useUpdateWorkspaceMutation();
  const toast = useToast();
  const { portalEnabled } = workspace.settings;
  const address = `${window.location.origin}/portal/${workspace.slug}`;
  return (
    <Section
      title="Customer portal"
      description="A help center for everybody, and a place where customers write to you and follow their tickets."
      actions={
        <Pill tone={portalEnabled ? 'success' : 'neutral'}>
          {portalEnabled ? 'Open' : 'Closed'}
        </Pill>
      }
    >
      <p className="mb-4 break-all">
        {portalEnabled ? (
          <a
            href={address}
            target="_blank"
            rel="noreferrer"
            className="text-accent font-medium underline underline-offset-4"
          >
            {address}
          </a>
        ) : (
          <span className="text-ink-muted">
            Nobody can open it now, and customers get no emails.
          </span>
        )}
      </p>
      <Button
        variant="secondary"
        busy={isLoading}
        onClick={() =>
          void update({ workspaceId: workspace.id, settings: { portalEnabled: !portalEnabled } })
            .unwrap()
            .then(() => toast.success(portalEnabled ? 'Portal closed.' : 'Portal opened.'))
            .catch(toast.error)
        }
      >
        {portalEnabled ? 'Close the portal' : 'Open the portal'}
      </Button>
    </Section>
  );
}

interface DangerFormProps {
  onDone: () => void;
}

function TransferForm({ workspaceId, onDone }: DangerFormProps & { workspaceId: string }) {
  const { workspace } = useWorkspace();
  const { data } = useListMembersQuery({ workspaceId, status: 'active', limit: 100 });
  const [transfer] = useTransferOwnershipMutation();
  const toast = useToast();
  const others = data?.data.filter(({ id }) => id !== workspace.membershipId) ?? [];
  const { register, errors, formProps } = useApiForm(transferOwnershipSchema, {
    defaultValues: { membershipId: '', password: '' },
    onSubmit: async (values) => {
      await transfer({ workspaceId, ...values }).unwrap();
      onDone();
      toast.success('Ownership transferred. You are now an admin.');
    },
  });
  return (
    <Form {...formProps} submitLabel="Transfer ownership" onCancel={onDone}>
      <SelectField
        label="New owner"
        hint={data && others.length === 0 ? 'Invite someone first.' : undefined}
        error={errors.membershipId && 'Choose a member.'}
        {...register('membershipId')}
      >
        <option value="">Choose a member</option>
        {others.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
      <PasswordField
        label="Your password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register('password')}
      />
    </Form>
  );
}

function DeleteForm({ workspace, onDone }: DangerFormProps & { workspace: Workspace }) {
  const [remove] = useDeleteWorkspaceMutation();
  const { register, errors, formProps } = useApiForm(deleteWorkspaceSchema, {
    defaultValues: { confirmSlug: '', password: '' },
    onSubmit: (values) => remove({ workspaceId: workspace.id, ...values }).unwrap(),
  });
  return (
    <Form {...formProps} submitLabel="Delete workspace" onCancel={onDone}>
      <TextField
        label={`Type ${workspace.slug} to confirm`}
        autoComplete="off"
        spellCheck={false}
        error={errors.confirmSlug?.message}
        {...register('confirmSlug')}
      />
      <PasswordField
        label="Your password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register('password')}
      />
    </Form>
  );
}
