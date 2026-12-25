import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';
import type { Logger } from 'pino';

// Wraps query operators found in filters in $eq, so input such as
// { "email": { "$ne": null } } cannot change what a query means.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);
// Queries inside runInTransaction() join the transaction without passing a session around.
mongoose.set('transactionAsyncLocalStorage', true);

export async function connectDatabase(uri: string, logger: Logger): Promise<void> {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  // Unique indexes are part of our rules, so startup fails if one cannot be built.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  logger.info('MongoDB connected');
}

type Task = () => void;
const waitingForCommit = new AsyncLocalStorage<Task[]>();

/** All changes made in `work` are saved together, or none are. It may run more than once. */
export async function runInTransaction<T>(work: () => Promise<T>): Promise<T> {
  let tasks: Task[] = [];
  const result = await mongoose.connection.transaction(() => {
    // Another attempt starts again, so nothing of the failed one may be announced.
    tasks = [];
    return waitingForCommit.run(tasks, work);
  });
  for (const task of tasks) task();
  return result;
}

/** Runs once the changes are saved, or never if they are not. Outside a transaction: now. */
export function afterCommit(task: Task): void {
  const tasks = waitingForCommit.getStore();
  if (tasks) tasks.push(task);
  else task();
}

export async function pingDatabase(): Promise<void> {
  if (!mongoose.connection.db) throw new Error('MongoDB is not connected');
  await mongoose.connection.db.admin().ping();
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
