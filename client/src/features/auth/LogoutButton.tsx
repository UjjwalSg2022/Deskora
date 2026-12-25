import { Button } from '../../components/ui/Button';
import { useToast } from '../../hooks/use-toast';
import { useLogoutMutation } from './auth-api';

export function LogoutButton() {
  const [logout, { isLoading }] = useLogoutMutation();
  const toast = useToast();
  return (
    <Button
      variant="ghost"
      size="sm"
      busy={isLoading}
      onClick={() => void logout().unwrap().catch(toast.error)}
    >
      Log out
    </Button>
  );
}
