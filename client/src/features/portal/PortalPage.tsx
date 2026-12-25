import type { ReactNode } from 'react';
import { useTitle } from '../../hooks/use-title';

interface PortalPageProps {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}

export function PortalPage({ title, actions, children }: PortalPageProps) {
  useTitle(title);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-7 sm:px-6">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {actions}
      </header>
      {children}
    </div>
  );
}
