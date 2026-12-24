import { resetPasswordSchema } from '@deskora/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { buttonClass } from '../../components/ui/button-styles';
import { PasswordField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { useAppDispatch } from '../../hooks/store';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useResetPasswordMutation } from './auth-api';
import { BrokenLink } from './BrokenLink';
import { useLinkToken } from './redirects';
import { signedOut } from './session-slice';

const formSchema = resetPasswordSchema.omit({ token: true });

export function ResetPasswordPage() {
  const token = useLinkToken();
  const dispatch = useAppDispatch();
  const [reset] = useResetPasswordMutation();
  const [done, setDone] = useState(false);
  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: { password: '' },
    onSubmit: async ({ password }) => {
      await reset({ token, password }).unwrap();
      // The reset ended every session of the account, so this tab starts fresh as well.
      dispatch(signedOut('logout'));
      setDone(true);
    },
  });
  const newLink = <TextLink to="/forgot-password">Get a new link</TextLink>;

  if (done) {
    return (
      <AuthLayout
        title="Your password is changed"
        description="You were logged out on every device. Log in with the new password."
      >
        <Link to="/login" className={`${buttonClass()} w-full`}>
          Log in
        </Link>
      </AuthLayout>
    );
  }
  if (!token) return <BrokenLink action={newLink} />;
  return (
    <AuthLayout title="Choose a new password" footer={<>Link expired? {newLink}</>}>
      <Form {...formProps} submitLabel="Change password" wide>
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint="At least 10 characters. A few unrelated words work well."
          error={errors.password?.message}
          {...register('password')}
        />
      </Form>
    </AuthLayout>
  );
}
