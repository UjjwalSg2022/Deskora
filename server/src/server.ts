import { createServer } from 'node:http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase, pingDatabase } from './config/database';
import { parseEnv, type Env } from './config/env';
import { createLogger } from './config/logger';
import { createMailer } from './config/mailer';
import { connectRedis } from './config/redis';
import { createRealtime } from './sockets/realtime';
import { createBackground } from './utils/background';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function loadEnvOrExit(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    // The logger needs a valid configuration, so this message is written directly.
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}

const env = loadEnvOrExit();
const logger = createLogger(env);

async function start(): Promise<void> {
  const [redis] = await Promise.all([
    connectRedis(env.REDIS_URL, logger),
    connectDatabase(env.MONGODB_URI, logger),
  ]);

  const background = createBackground(logger);
  const app = createApp({
    env,
    logger,
    redis,
    mailer: createMailer(env),
    background,
    readinessChecks: { mongodb: pingDatabase, redis: () => redis.ping() },
  });
  const server = createServer(app);
  const realtime = createRealtime({ httpServer: server, env, logger, redis });

  // Finish requests that are already running, then close the connections.
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Shutting down');
    setTimeout(() => {
      logger.error('Shutdown took too long, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    // Ends the live connections and waits for the running requests.
    realtime
      .close()
      // Emails may still be on their way, and they need the database.
      .then(() => background.idle())
      .then(() => {
        redis.disconnect();
        return disconnectDatabase();
      })
      .then(() => {
        logger.info('Shutdown complete');
        process.exit(0);
      })
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Shutdown failed');
        process.exit(1);
      });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  server.on('error', (error) => {
    logger.fatal({ err: error }, 'HTTP server failed');
    process.exit(1);
  });
  server.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));
}

start().catch((error: unknown) => {
  logger.fatal({ err: error }, 'Startup failed');
  process.exit(1);
});
