import { loginSchema } from '@deskora/shared';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { Alert } from '../../components/ui/Alert';
import { PasswordField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useAppSelector } from '../../hooks/store';
import { AuthLayout } from '../../layouts/AuthLayout';
import { hasCode } from '../../services/api-error';
import { useLoginMutation } from './auth-api';
import { ResendVerification } from './ResendVerification';

export function LoginPage() {
  const expired = useAppSelector((state) => state.session.reason === 'expired');
  const { state } = useLocation() as { state: { email?: string } | null };
  const [login] = useLoginMutation();
  const [unverified, setUnverified] = useState<string | null>(null);

  const { register, errors, formProps } = useApiForm(loginSchema, {
    defaultValues: { email: state?.email ?? '', password: '' },
    onSubmit: async (values) => {
      setUnverified(null);
      try {
        await login(values).unwrap();
      } catch (error) {
        if (!hasCode(error, 'EMAIL_NOT_VERIFIED')) throw error;
        setUnverified(values.email);
      }
    },
  });

  return (
    <AuthLayout
      title="Log in"
      footer={
        <>
          New to Deskora? <TextLink to="/register">Create an account</TextLink>
        </>
      }
    >
      {expired && !unverified && (
        <div className="mb-4">
          <Alert tone="info">Your session ended. Log in to continue.</Alert>
        </div>
      )}
      {unverified && (
        <div className="mb-4">
          <Alert tone="warning">
            <p className="mb-2">Confirm your email before you log in.</p>
            <ResendVerification email={unverified} />
          </Alert>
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
          <TextLink to="/forgot-password">Forgot your password?</TextLink>
        </p>
      </Form>
    </AuthLayout>
  );
}
