import { Button } from '../../components/ui/Button';
import { useToast } from '../../hooks/use-toast';
import { useResendVerificationMutation } from './auth-api';

export function ResendVerification({ email }: { email: string }) {
  const [resend, { isLoading, isSuccess }] = useResendVerificationMutation();
  const toast = useToast();
  const send = () => resend({ email }).unwrap().catch(toast.error);
  return (
    <Button
      variant="secondary"
      size="sm"
      busy={isLoading}
      disabled={isSuccess}
      onClick={() => void send()}
    >
      {isSuccess ? 'Email sent' : 'Send the email again'}
    </Button>
  );
}
