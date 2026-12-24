import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../components/shared/Logo';
import { useTitle } from '../hooks/use-title';

interface AuthLayoutProps {
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
}

/** The frame of every page outside a workspace: one task in the middle of the screen. */
export function AuthLayout({ title, description, footer, children }: AuthLayoutProps) {
  useTitle(title);
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-10 sm:pt-[14dvh]">
      <header className="mb-8">
        <Link to="/" className="rounded-control">
          <Logo />
        </Link>
      </header>
      <main className="border-line bg-surface rounded-card w-full max-w-md border p-6 sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-ink-muted mt-1.5 leading-5">{description}</p>}
        {children && <div className="mt-6">{children}</div>}
      </main>
      {footer && <footer className="text-ink-muted mt-5 text-center">{footer}</footer>}
    </div>
  );
}
