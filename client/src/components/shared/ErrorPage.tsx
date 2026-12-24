import { Button } from '../ui/Button';
import { MessagePage } from './MessagePage';

/** Shown when a page crashes while rendering. React logs the error to the console. */
export function ErrorPage() {
  return (
    <MessagePage
      title="This page stopped working"
      description="Reload to try again. If it keeps happening, contact your administrator."
      action={<Button onClick={() => window.location.reload()}>Reload page</Button>}
    />
  );
}
