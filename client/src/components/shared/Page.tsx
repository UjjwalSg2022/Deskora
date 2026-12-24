import type { ReactNode } from 'react';
import { useTitle } from '../../hooks/use-title';

interface PageProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** `narrow` keeps forms readable on wide screens. */
  width?: 'full' | 'narrow';
  children: ReactNode;
}

export function Page({ title, description, actions, width = 'full', children }: PageProps) {
  useTitle(title);
  return (
    <div
      className={`mx-auto w-full px-4 py-6 sm:px-6 ${width === 'narrow' ? 'max-w-3xl' : 'max-w-7xl'}`}
    >
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-ink-muted mt-1 leading-5">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <div className="border-line bg-surface rounded-card overflow-hidden border">{children}</div>
  );
}

interface SectionProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}

/** A titled block on a settings page. */
export function Section({ title, description, actions, children }: SectionProps) {
  return (
    <section
      aria-label={title}
      className="border-line bg-surface rounded-card mb-5 border p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {description && <p className="text-ink-muted mt-1 leading-5">{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
