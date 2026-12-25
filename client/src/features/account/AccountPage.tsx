import { changePasswordSchema, updateProfileSchema } from '@deskora/shared';
import { useState } from 'react';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Page, Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { TimezoneField } from '../../components/shared/TimezoneField';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PasswordField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { describeDevice } from '../../utils/device';
import { deviceTimezone, formatAgo } from '../../utils/format';
import {
  useChangePasswordMutation,
  useEndOtherSessionsMutation,
  useEndSessionMutation,
  useListSessionsQuery,
  useUpdateProfileMutation,
} from '../auth/auth-api';
import { useLeaveWorkspaceMutation } from '../workspace/workspace-api';
import { useWorkspace } from '../workspace/workspace-context';

const profileSchema = z.strictObject({
  name: updateProfileSchema.shape.name.unwrap(),
  timezone: updateProfileSchema.shape.timezone.unwrap(),
});

export function AccountPage() {
  const { workspace } = useWorkspace();
  return (
    <Page title="My account" width="narrow">
      <Profile />
      <Password />
      <Sessions />
      {workspace.role !== 'owner' && <Leave />}
    </Page>
  );
}

function Profile() {
  const { user } = useWorkspace();
  const [update] = useUpdateProfileMutation();
  const toast = useToast();
  const { register, errors, formProps } = useApiForm(profileSchema, {
    defaultValues: { name: user.name, timezone: user.timezone ?? deviceTimezone() },
    onSubmit: async (values) => {
      await update(values).unwrap();
      toast.success('Profile saved.');
    },
  });
  return (
    <Section title="Profile">
      <Form {...formProps} submitLabel="Save">
        <TextField
          label="Name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField label="Email" value={user.email} disabled readOnly />
        <TimezoneField
          label="Timezone"
          error={errors.timezone?.message}
          {...register('timezone')}
        />
      </Form>
    </Section>
  );
}

function Password() {
  const [change] = useChangePasswordMutation();
  const toast = useToast();
  const { register, errors, reset, formProps } = useApiForm(changePasswordSchema, {
    defaultValues: { currentPassword: '', newPassword: '' },
    onSubmit: async (values) => {
      await change(values).unwrap();
      reset();
      toast.success('Password changed. Your other devices were logged out.');
    },
  });
  return (
    <Section title="Password" description="Changing it logs you out on your other devices.">
      <Form {...formProps} submitLabel="Change password">
        <PasswordField
          label="Current password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register('currentPassword')}
        />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint="At least 10 characters."
          error={errors.newPassword?.message}
          {...register('newPassword')}
        />
      </Form>
    </Section>
  );
}

function Sessions() {
  const { data: sessions, error, refetch } = useListSessionsQuery();
  const [end] = useEndSessionMutation();
  const [endOthers, endingOthers] = useEndOtherSessionsMutation();
  const toast = useToast();
  const hasOthers = sessions?.some(({ current }) => !current);
  return (
    <Section
      title="Where you are logged in"
      actions={
        hasOthers && (
          <Button
            variant="secondary"
            size="sm"
            busy={endingOthers.isLoading}
            onClick={() => void endOthers().unwrap().catch(toast.error)}
          >
            Log out all others
          </Button>
        )
      }
    >
      {!sessions &&
        (error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />)}
      <ul className="divide-line divide-y">
        {sessions?.map(({ id, userAgent, ip, lastUsedAt, current }) => (
          <li key={id} className="flex items-center justify-between gap-4 py-3 last:pb-0">
            <div className="min-w-0">
              <p className="font-medium">{describeDevice(userAgent)}</p>
              <p className="text-ink-muted">
                {current ? 'This device' : `Last used ${formatAgo(lastUsedAt)}`}
                {ip && ` · ${ip}`}
              </p>
            </div>
            {!current && (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Log out ${describeDevice(userAgent)}`}
                onClick={() => void end(id).unwrap().catch(toast.error)}
              >
                Log out
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Leave() {
  const { workspace } = useWorkspace();
  const [asking, setAsking] = useState(false);
  const [leave] = useLeaveWorkspaceMutation();
  return (
    <Section
      title={`Leave ${workspace.name}`}
      description="You lose access at once, and your unfinished tickets go back to your team."
    >
      <Button variant="danger" onClick={() => setAsking(true)}>
        Leave workspace
      </Button>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Leave ${workspace.name}?`}
        description="To come back, you need a new invitation."
        confirmLabel="Leave workspace"
        onConfirm={() => leave(workspace.id).unwrap()}
      />
    </Section>
  );
}
