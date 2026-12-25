import type { ReactNode } from 'react';

/** Someone is here now. The text says so, and the dot only helps to find it. */
export function Online({ children }: { children: ReactNode }) {
  return (
    <span className="text-success inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
      <span aria-hidden className="bg-success size-2 rounded-full" />
      {children}
    </span>
  );
}
