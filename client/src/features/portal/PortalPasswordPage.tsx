import { resetPasswordSchema } from '@deskora/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { buttonClass } from '../../components/ui/button-styles';
import { PasswordField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useLinkToken } from '../auth/redirects';
import { portalApi } from './portal-api';
import { usePortal } from './portal-context';
import { customerSignedOut } from './portal-session';
import { usePortalDispatch } from './portal-store';
import { PortalCard } from './PortalCard';

const formSchema = resetPasswordSchema.omit({ token: true });

interface PasswordFormProps {
  submitLabel: string;
  onSubmit: (password: string) => Promise<void>;
}

function PasswordForm({ submitLabel, onSubmit }: PasswordFormProps) {
  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: { password: '' },
    onSubmit: ({ password }) => onSubmit(password),
  });
  return (
    <Form {...formProps} submitLabel={submitLabel} wide>
      <PasswordField
        label="New password"
        autoComplete="new-password"
        hint="At least 10 characters. A few unrelated words work well."
        error={errors.password?.message}
        {...register('password')}
      />
    </Form>
  );
}

const BrokenLink = () => (
  <PortalCard
    title="This link is incomplete"
    description="Open it again from the email, or copy the whole address into your browser."
  />
);

/** The link of the first email. It proves the address, so the customer is logged in at once. */
export function ActivatePage() {
  const { name, to } = usePortal();
  const token = useLinkToken();
  const navigate = useNavigate();
  const [activate] = portalApi.useActivateMutation();
  if (!token) return <BrokenLink />;
  return (
    <PortalCard
      title="Choose a password"
      description={`With it you log in to the help center of ${name}.`}
      footer={
        <>
          Link expired? <TextLink to={to('register')}>Get a new one</TextLink>
        </>
      }
    >
      <PasswordForm
        submitLabel="Save and continue"
        onSubmit={async (password) => {
          await activate({ token, password }).unwrap();
          await navigate(to('tickets'), { replace: true });
        }}
      />
    </PortalCard>
  );
}

export function PortalResetPasswordPage() {
  const { to } = usePortal();
  const token = useLinkToken();
  const dispatch = usePortalDispatch();
  const [reset] = portalApi.useResetPasswordMutation();
  const [done, setDone] = useState(false);

  if (done) {
    return (
      <PortalCard
        title="Your password is changed"
        description="You were logged out on every device. Log in with the new password."
      >
        <Link to={to('login')} className={`${buttonClass()} w-full`}>
          Log in
        </Link>
      </PortalCard>
    );
  }
  if (!token) return <BrokenLink />;
  return (
    <PortalCard
      title="Choose a new password"
      footer={
        <>
          Link expired? <TextLink to={to('forgot-password')}>Get a new one</TextLink>
        </>
      }
    >
      <PasswordForm
        submitLabel="Change password"
        onSubmit={async (password) => {
          await reset({ token, password }).unwrap();
          // The reset ended every session of the account, so this tab starts fresh as well.
          dispatch(customerSignedOut('logout'));
          setDone(true);
        }}
      />
    </PortalCard>
  );
}
