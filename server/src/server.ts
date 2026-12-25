import { createServer } from 'node:http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase, pingDatabase } from './config/database';
import { createLogger } from './config/logger';
import { createMailer } from './config/mailer';
import { connectRedis } from './config/redis';
import { receiveFromWorker } from './events/relay';
import { takeInNotifications } from './jobs/notification-intake';
import { startWorkers } from './jobs/workers';
import { exitOnFailure, loadEnvOrExit, onShutdown } from './process';
import { createQueuedMailer } from './queues/queued-mailer';
import { createQueues } from './queues/queues';
import { createRealtime } from './sockets/realtime';
import { createFileStorage } from './storage/file-storage';
import { createBackground } from './utils/background';

const env = loadEnvOrExit();
const logger = createLogger(env);

async function start(): Promise<void> {
  const [redis] = await Promise.all([
    connectRedis(env.REDIS_URL, logger),
    connectDatabase(env.MONGODB_URI, logger),
  ]);

  const background = createBackground(logger);
  const queues = createQueues({ redis, logger });
  const direct = createMailer(env);
  const appUrl = env.APP_URL;
  const storage = createFileStorage(env);
  const app = createApp({
    env,
    logger,
    redis,
    mailer: createQueuedMailer({ queues, direct, logger }),
    background,
    storage,
    readinessChecks: { mongodb: pingDatabase, redis: () => redis.ping() },
  });
  const server = createServer(app);
  const realtime = createRealtime({ httpServer: server, env, logger, redis });
  const stopReceiving = await receiveFromWorker({ redis, logger });
  takeInNotifications({ queues, background, direct, appUrl, logger });
  const workers = env.RUN_WORKER_IN_API
    ? await startWorkers({ redis, logger, mailer: direct, queues, appUrl, storage })
    : null;

  onShutdown(logger, [
    // Ends the live connections and waits for the running requests.
    () => realtime.close(),
    () => workers?.close(),
    // Jobs may still be on their way to the queues, and some work needs the database.
    () => background.idle(),
    () => queues.close(),
    stopReceiving,
    () => redis.disconnect(),
    disconnectDatabase,
  ]);

  server.on('error', (error) => {
    logger.fatal({ err: error }, 'HTTP server failed');
    process.exit(1);
  });
  server.listen(env.PORT, () => logger.info(`API listening on http://localhost:${env.PORT}`));
}

exitOnFailure(logger, start);
