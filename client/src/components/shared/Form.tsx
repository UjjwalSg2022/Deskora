import type { ReactNode } from 'react';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

interface FormProps {
  onSubmit: (event: React.SyntheticEvent) => Promise<void>;
  /** A problem that belongs to no single field. */
  error?: string;
  submitLabel: string;
  busy: boolean;
  onCancel?: () => void;
  /** Fills the width, as on the sign-in pages. */
  wide?: boolean;
  children: ReactNode;
}

export function Form({ onSubmit, error, submitLabel, busy, onCancel, wide, children }: FormProps) {
  return (
    <form noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
      {error && <Alert tone="danger">{error}</Alert>}
      {children}
      <div className="flex justify-end gap-2 pt-1">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" busy={busy} className={wide ? 'w-full' : ''}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
