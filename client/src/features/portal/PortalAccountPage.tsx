import {
  changePasswordSchema,
  updatePortalProfileSchema,
  type PortalProfile,
} from '@deskora/shared';
import { z } from 'zod';
import { Form } from '../../components/shared/Form';
import { Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { PasswordField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useToast } from '../../hooks/use-toast';
import { portalApi } from './portal-api';
import { PortalPage } from './PortalPage';

export function PortalAccountPage() {
  const { data, error, refetch } = portalApi.useGetProfileQuery();
  return (
    <PortalPage title="My account">
      {data ? (
        <Profile key={data.id} profile={data} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Splash />
      )}
      <Password />
    </PortalPage>
  );
}

const { shape } = updatePortalProfileSchema;
/** An empty box clears the field. */
const optional = <T extends z.ZodType>(field: T) => z.union([z.literal(''), field]);
const profileSchema = z.strictObject({
  name: shape.name.unwrap(),
  phone: optional(shape.phone.unwrap().unwrap()),
  company: optional(shape.company.unwrap().unwrap()),
  emailNotifications: z.boolean(),
});

function Profile({ profile }: { profile: PortalProfile }) {
  const [update] = portalApi.useUpdateProfileMutation();
  const toast = useToast();
  const { register, errors, formProps } = useApiForm(profileSchema, {
    defaultValues: {
      name: profile.name,
      phone: profile.phone ?? '',
      company: profile.company ?? '',
      emailNotifications: profile.emailNotifications,
    },
    onSubmit: async ({ phone, company, ...values }) => {
      await update({ ...values, phone: phone || null, company: company || null }).unwrap();
      toast.success('Your details are saved.');
    },
  });
  return (
    <Section title="Your details">
      <Form {...formProps} submitLabel="Save">
        <TextField
          label="Your name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Email"
          value={profile.email}
          hint="To change it, ask the team."
          disabled
          readOnly
        />
        <TextField
          label="Phone (optional)"
          type="tel"
          autoComplete="tel"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <TextField
          label="Company (optional)"
          autoComplete="organization"
          error={errors.company?.message}
          {...register('company')}
        />
        <label className="flex min-h-8 cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            className="accent-accent size-4 shrink-0"
            {...register('emailNotifications')}
          />
          Send me an email when the team answers or solves a request
        </label>
      </Form>
    </Section>
  );
}

function Password() {
  const [change] = portalApi.useChangePasswordMutation();
  const toast = useToast();
  const { register, reset, errors, formProps } = useApiForm(changePasswordSchema, {
    defaultValues: { currentPassword: '', newPassword: '' },
    onSubmit: async (values) => {
      await change(values).unwrap();
      reset();
      toast.success('Password changed. Your other devices were logged out.');
    },
  });
  return (
    <Section title="Password">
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
