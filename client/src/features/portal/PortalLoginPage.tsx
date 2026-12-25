import { loginSchema } from '@deskora/shared';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { Alert } from '../../components/ui/Alert';
import { PasswordField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { portalApi } from './portal-api';
import { usePortal } from './portal-context';
import { usePortalSelector } from './portal-store';
import { PortalCard } from './PortalCard';

export function PortalLoginPage() {
  const { name, to } = usePortal();
  const expired = usePortalSelector((state) => state.portalSession.reason === 'expired');
  const [login] = portalApi.useLoginMutation();
  const { register, errors, formProps } = useApiForm(loginSchema, {
    defaultValues: { email: '', password: '' },
    onSubmit: (values) => login(values).unwrap(),
  });
  return (
    <PortalCard
      title="Log in"
      description={`See your requests to ${name} and write to the team.`}
      footer={
        <>
          First time here? <TextLink to={to('register')}>Create an account</TextLink>
        </>
      }
    >
      {expired && (
        <div className="mb-4">
          <Alert tone="info">Your session ended. Log in to continue.</Alert>
        </div>
      )}
      <Form {...formProps} submitLabel="Log in" wide>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <p>
          <TextLink to={to('forgot-password')}>Forgot your password?</TextLink>
        </p>
      </Form>
    </PortalCard>
  );
}
