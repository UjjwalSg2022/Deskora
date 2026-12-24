import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { useGetReadinessQuery } from './system-api';

export function SystemStatus() {
  const { isSuccess, isFetching, refetch } = useGetReadinessQuery();

  return (
    <section
      aria-labelledby="system-status"
      className="border-line bg-surface rounded-card flex w-full flex-wrap items-center justify-between gap-4 border p-4"
    >
      <div>
        <h2 id="system-status" className="font-medium">
          System status
        </h2>
        <p role="status" className="mt-1 flex items-center gap-2">
          {isFetching ? (
            <>
              <LoaderCircle aria-hidden className="text-ink-muted size-4 animate-spin" />
              <span className="text-ink-muted">Checking…</span>
            </>
          ) : isSuccess ? (
            <>
              <CircleCheck aria-hidden className="text-success size-4" />
              <span className="text-success">API, database and Redis are ready</span>
            </>
          ) : (
            <>
              <CircleAlert aria-hidden className="text-danger size-4" />
              <span className="text-danger">The API is not ready</span>
            </>
          )}
        </p>
      </div>
      <Button variant="secondary" disabled={isFetching} onClick={() => void refetch()}>
        Check again
      </Button>
    </section>
  );
}
