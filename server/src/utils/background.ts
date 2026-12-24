import type { Logger } from 'pino';

export interface Background {
  /** Starts work that the response does not wait for. Failures are logged. */
  run(name: string, task: () => Promise<void>): void;
  /** Resolves when all started work has ended. Used at shutdown and in tests. */
  idle(): Promise<void>;
}

/** Work that is lost if the process dies. The queue replaces it for email in Phase 7. */
export function createBackground(logger: Logger): Background {
  const running = new Set<Promise<void>>();
  return {
    run(name, task) {
      const promise = task()
        .catch((error: unknown) =>
          logger.error({ err: error, task: name }, 'Background task failed'),
        )
        .finally(() => running.delete(promise));
      running.add(promise);
    },
    async idle() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
