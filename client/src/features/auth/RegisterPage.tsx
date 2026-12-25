import { registerSchema } from '@deskora/shared';
import { useState } from 'react';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { PasswordField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useRegisterMutation } from './auth-api';
import { ResendVerification } from './ResendVerification';

export function RegisterPage() {
  const [createAccount] = useRegisterMutation();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { register, errors, formProps } = useApiForm(registerSchema, {
    defaultValues: { name: '', email: '', password: '' },
    onSubmit: async (values) => {
      await createAccount(values).unwrap();
      setSentTo(values.email);
    },
  });

  // The same words whether or not the email has an account. The email tells its owner.
  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        description={
          <>
            We sent a message to <strong className="text-ink">{sentTo}</strong>. Open the link in it
            to confirm your email. It works for 24 hours.
          </>
        }
        footer={<TextLink to="/login">Back to login</TextLink>}
      >
        <ResendVerification email={sentTo} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      description="Next you confirm your email, then you set up your workspace."
      footer={
        <>
          Already have an account? <TextLink to="/login">Log in</TextLink>
        </>
      }
    >
      <Form {...formProps} submitLabel="Create account" wide>
        <TextField
          label="Your name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Work email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          label="Password"
          autoComplete="new-password"
          hint="At least 10 characters. A few unrelated words work well."
          error={errors.password?.message}
          {...register('password')}
        />
      </Form>
    </AuthLayout>
  );
}
