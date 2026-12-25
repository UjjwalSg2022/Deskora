import type { Report } from '@deskora/shared';
import type { ReactNode } from 'react';
import { ErrorState, Splash } from '../../components/shared/states';
import { formatAgo } from '../../utils/format';
import { Definitions, type Term } from './Definitions';

interface Loaded<T> {
  /** The last answer. It stays on the screen while another period loads. */
  data?: T;
  currentData?: T;
  error?: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/** Loading and errors of a report, and below it what its numbers mean. */
export function ReportFrame<T extends Report>({
  report,
  terms,
  children,
}: {
  report: Loaded<T>;
  terms: Term[];
  children: (data: T) => ReactNode;
}) {
  const { data, currentData, error, isFetching, refetch } = report;
  if (error && !currentData) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!data) return <Splash />;
  const isOld = isFetching && !currentData;
  return (
    <div
      aria-busy={isOld}
      className={`transition-opacity duration-150 ${isOld ? 'opacity-50' : ''}`}
    >
      {children(data)}
      <Definitions terms={terms} />
      <p className="text-ink-muted mt-3 text-xs">Counted {formatAgo(data.generatedAt)}.</p>
    </div>
  );
}
