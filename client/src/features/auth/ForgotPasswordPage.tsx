import { emailOnlySchema } from '@deskora/shared';
import { useState } from 'react';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useForgotPasswordMutation } from './auth-api';

export function ForgotPasswordPage() {
  const [sendLink] = useForgotPasswordMutation();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { register, errors, formProps } = useApiForm(emailOnlySchema, {
    defaultValues: { email: '' },
    onSubmit: async (values) => {
      await sendLink(values).unwrap();
      setSentTo(values.email);
    },
  });
  const back = <TextLink to="/login">Back to login</TextLink>;

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        description={
          <>
            If <strong className="text-ink">{sentTo}</strong> has an account, a link to choose a new
            password is on its way. It works for 1 hour.
          </>
        }
        footer={back}
      />
    );
  }
  return (
    <AuthLayout
      title="Forgot your password?"
      description="Enter your email and we will send you a link to choose a new one."
      footer={back}
    >
      <Form {...formProps} submitLabel="Send the link" wide>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
      </Form>
    </AuthLayout>
  );
}
