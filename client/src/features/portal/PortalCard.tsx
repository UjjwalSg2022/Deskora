import type { ReactNode } from 'react';
import { useTitle } from '../../hooks/use-title';

interface PortalCardProps {
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}

/** One task in the middle of the page, such as logging in. */
export function PortalCard({ title, description, footer, children }: PortalCardProps) {
  useTitle(title);
  return (
    <div className="mx-auto w-full max-w-md px-4 py-10 sm:py-16">
      <div className="border-line bg-surface rounded-card border p-6 sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-ink-muted mt-1.5 leading-6">{description}</p>}
        {children && <div className="mt-6">{children}</div>}
      </div>
      {footer && <p className="text-ink-muted mt-5 text-center">{footer}</p>}
    </div>
  );
}
