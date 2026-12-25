import type { Logger } from 'pino';
import { parseEnv, type Env } from './config/env';

const SHUTDOWN_TIMEOUT_MS = 10_000;

export function loadEnvOrExit(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    // The logger needs a valid configuration, so this message is written directly.
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

/** Runs the steps one after the other when the process is asked to stop. */
export function onShutdown(logger: Logger, steps: (() => unknown)[]): void {
  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Shutting down');
    setTimeout(() => {
      logger.error('Shutdown took too long, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    try {
      for (const step of steps) await step();
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (error) {
      logger.error({ err: error }, 'Shutdown failed');
      process.exit(1);
    }
  };
  process.on('SIGTERM', (signal) => void shutdown(signal));
  process.on('SIGINT', (signal) => void shutdown(signal));
}

export function exitOnFailure(logger: Logger, start: () => Promise<void>): void {
  start().catch((error: unknown) => {
    logger.fatal({ err: error }, 'Startup failed');
    process.exit(1);
  });
}
