import type { ReactNode } from 'react';

interface MessagePageProps {
  title: string;
  description: string;
  action: ReactNode;
}

export function MessagePage({ title, description, action }: MessagePageProps) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-3 px-6">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-ink-muted leading-6">{description}</p>
      {action}
    </main>
  );
}
