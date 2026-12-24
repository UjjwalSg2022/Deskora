import {
  registerSchema,
  type AcceptInvitationInput,
  type InvitationPreview,
} from '@deskora/shared';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Form } from '../../components/shared/Form';
import { ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { Button } from '../../components/ui/Button';
import { buttonClass } from '../../components/ui/button-styles';
import { PasswordField, TextField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useAppDispatch, useAppSelector } from '../../hooks/store';
import { useToast } from '../../hooks/use-toast';
import { AuthLayout } from '../../layouts/AuthLayout';
import { hasCode } from '../../services/api-error';
import { ROLE_LABELS } from '../../utils/labels';
import { useGetMeQuery } from '../auth/auth-api';
import { BrokenLink } from '../auth/BrokenLink';
import { LogoutButton } from '../auth/LogoutButton';
import { HOME, useLinkToken } from '../auth/redirects';
import { signedIn } from '../auth/session-slice';
import { useAcceptInvitationMutation, usePreviewInvitationQuery } from './member-api';

const newAccountSchema = registerSchema.omit({ email: true });

type Join = (input: Omit<AcceptInvitationInput, 'token'>) => Promise<void>;

export function InvitePage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const isSignedIn = useAppSelector((state) => state.session.status === 'signedIn');
  const [accept] = useAcceptInvitationMutation();
  // After joining, the link is used up. Asking about it again would only show an error.
  const [joined, setJoined] = useState(false);
  const preview = usePreviewInvitationQuery(token, { skip: !token || joined });

  const join: Join = async (input) => {
    const result = await accept({ token, ...input }).unwrap();
    setJoined(true);
    dispatch(signedIn(result));
    await navigate(HOME, { replace: true });
  };

  if (!token) return <BrokenLink action={<TextLink to="/login">Go to login</TextLink>} />;
  if (hasCode(preview.error, 'TOKEN_INVALID')) {
    return (
      <AuthLayout
        title="This invitation no longer works"
        description="It has expired, was already used, or was withdrawn. Ask the person who invited you for a new one."
        footer={<TextLink to={HOME}>Go to Deskora</TextLink>}
      />
    );
  }
  if (preview.error) {
    return (
      <AuthLayout title="Invitation">
        <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />
      </AuthLayout>
    );
  }
  if (!preview.data || joined) return <Splash />;

  const { workspaceName, role, accountExists, email } = preview.data;
  return (
    <AuthLayout
      title={`Join ${workspaceName}`}
      description={`You are invited as ${ROLE_LABELS[role].toLowerCase()}, with the email ${email}.`}
    >
      {isSignedIn ? (
        <JoinSignedIn invitation={preview.data} join={join} />
      ) : accountExists ? (
        <LoginFirst />
      ) : (
        <JoinWithNewAccount join={join} />
      )}
    </AuthLayout>
  );
}

function JoinSignedIn({ invitation, join }: { invitation: InvitationPreview; join: Join }) {
  const { currentData: me } = useGetMeQuery();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!me) return <Splash />;
  if (me.user.email !== invitation.email) {
    return (
      <>
        <p className="mb-3 leading-5">
          You are logged in as {me.user.email}. Log out, then open this invitation again.
        </p>
        <LogoutButton />
      </>
    );
  }
  const onClick = async () => {
    setBusy(true);
    try {
      await join({});
    } catch (error) {
      toast.error(error);
      setBusy(false);
    }
  };
  return (
    <Button className="w-full" busy={busy} onClick={() => void onClick()}>
      Join as {me.user.name}
    </Button>
  );
}

/** A forwarded email should not open someone's account, so they have to log in. */
function LoginFirst() {
  const { pathname, hash } = useLocation();
  return (
    <>
      <p className="mb-4 leading-5">You already have a Deskora account. Log in to accept.</p>
      <Link to="/login" state={{ from: { pathname, hash } }} className={`${buttonClass()} w-full`}>
        Log in
      </Link>
    </>
  );
}

function JoinWithNewAccount({ join }: { join: Join }) {
  const { register, errors, formProps } = useApiForm(newAccountSchema, {
    defaultValues: { name: '', password: '' },
    onSubmit: join,
  });
  return (
    <Form {...formProps} submitLabel="Create account and join" wide>
      <TextField
        label="Your name"
        autoComplete="name"
        error={errors.name?.message}
        {...register('name')}
      />
      <PasswordField
        label="Password"
        autoComplete="new-password"
        hint="At least 10 characters. A few unrelated words work well."
        error={errors.password?.message}
        {...register('password')}
      />
    </Form>
  );
}
