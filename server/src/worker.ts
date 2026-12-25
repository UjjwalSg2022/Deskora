/** Runs only the background jobs. Set RUN_WORKER_IN_API=false for the API next to it. */
import { connectDatabase, disconnectDatabase } from './config/database';
import { createLogger } from './config/logger';
import { createMailer } from './config/mailer';
import { connectRedis } from './config/redis';
import { sendToApi } from './events/relay';
import { takeInNotifications } from './jobs/notification-intake';
import { startWorkers } from './jobs/workers';
import { exitOnFailure, loadEnvOrExit, onShutdown } from './process';
import { createQueues } from './queues/queues';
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
  const mailer = createMailer(env);
  const appUrl = env.APP_URL;
  const storage = createFileStorage(env);
  const stopSending = sendToApi({ redis, logger });
  takeInNotifications({ queues, background, direct: mailer, appUrl, logger });
  const workers = await startWorkers({ redis, logger, mailer, queues, appUrl, storage });

  onShutdown(logger, [
    () => workers.close(),
    () => background.idle(),
    () => queues.close(),
    stopSending,
    () => redis.disconnect(),
    disconnectDatabase,
  ]);
}

exitOnFailure(logger, start);
