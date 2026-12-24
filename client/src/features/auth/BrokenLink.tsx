import type { ReactNode } from 'react';
import { AuthLayout } from '../../layouts/AuthLayout';

export function BrokenLink({ action }: { action: ReactNode }) {
  return (
    <AuthLayout
      title="This link is incomplete"
      description="Open it again from the email, or copy the whole address into your browser."
      footer={action}
    />
  );
}
