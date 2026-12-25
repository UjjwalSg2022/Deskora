import { portalRegisterSchema } from '@deskora/shared';
import { useState } from 'react';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { portalApi } from './portal-api';
import { usePortal } from './portal-context';
import { PortalCard } from './PortalCard';

export function PortalRegisterPage() {
  const { name, to } = usePortal();
  const [createAccount] = portalApi.useRegisterMutation();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { register, errors, formProps } = useApiForm(portalRegisterSchema, {
    defaultValues: { name: '', email: '' },
    onSubmit: async (values) => {
      await createAccount(values).unwrap();
      setSentTo(values.email);
    },
  });

  // The same words whether or not the email is known. The email tells its owner.
  if (sentTo) {
    return (
      <PortalCard
        title="Check your email"
        description={
          <>
            We sent a message to <strong className="text-ink">{sentTo}</strong>. Open the link in it
            to choose a password. Nothing arrived after a few minutes? Look in your spam folder.
          </>
        }
        footer={<TextLink to={to('login')}>Back to login</TextLink>}
      />
    );
  }
  return (
    <PortalCard
      title="Create your account"
      description={`Use the email that ${name} knows, and you also find your earlier requests.`}
      footer={
        <>
          Already have an account? <TextLink to={to('login')}>Log in</TextLink>
        </>
      }
    >
      <Form {...formProps} submitLabel="Continue" wide>
        <TextField
          label="Your name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          hint="We send a link to this address, where you choose a password."
          error={errors.email?.message}
          {...register('email')}
        />
      </Form>
    </PortalCard>
  );
}
