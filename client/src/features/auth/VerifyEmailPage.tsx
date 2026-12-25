import { verifyEmailSchema } from '@deskora/shared';
import { useNavigate } from 'react-router';
import { Form } from '../../components/shared/Form';
import { TextLink } from '../../components/shared/TextLink';
import { PasswordField } from '../../components/ui/Field';
import { useApiForm } from '../../hooks/use-api-form';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useVerifyEmailMutation } from './auth-api';
import { BrokenLink } from './BrokenLink';
import { HOME, useLinkToken } from './redirects';

const formSchema = verifyEmailSchema.omit({ token: true });

export function VerifyEmailPage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const [verify] = useVerifyEmailMutation();
  const { register, errors, formProps } = useApiForm(formSchema, {
    defaultValues: { password: '' },
    onSubmit: async ({ password }) => {
      await verify({ token, password }).unwrap();
      await navigate(HOME, { replace: true });
    },
  });

  if (!token) return <BrokenLink action={<TextLink to="/login">Go to login</TextLink>} />;
  return (
    <AuthLayout
      title="Confirm your email"
      description="Enter the password you signed up with. It shows that you created this account."
      footer={
        <>
          Link expired? <TextLink to="/login">Log in</TextLink> to get a new one.
        </>
      }
    >
      <Form {...formProps} submitLabel="Confirm and continue" wide>
        <PasswordField
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
      </Form>
    </AuthLayout>
  );
}
