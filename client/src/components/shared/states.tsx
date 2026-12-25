import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { messageOf } from '../../services/api-error';
import { Button } from '../ui/Button';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <Icon aria-hidden className="text-ink-muted size-6" strokeWidth={1.5} />
      <h2 className="mt-3 font-medium">{title}</h2>
      <p className="text-ink-muted mt-1 max-w-sm leading-5">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-14 text-center">
      <p className="max-w-sm leading-5">{messageOf(error)}</p>
      <Button variant="secondary" className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** While the app finds out who is signed in, or loads the code of a page. */
export function Splash() {
  return (
    <div role="status" aria-label="Loading" className="grid min-h-60 flex-1 place-items-center">
      <LoaderCircle aria-hidden className="text-ink-muted size-5 animate-spin" />
    </div>
  );
}
