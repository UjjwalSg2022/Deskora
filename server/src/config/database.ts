import mongoose from 'mongoose';
import type { Logger } from 'pino';

// Wraps query operators found in filters in $eq, so input such as
// { "email": { "$ne": null } } cannot change what a query means.
mongoose.set('sanitizeFilter', true);
mongoose.set('strictQuery', true);

export async function connectDatabase(uri: string, logger: Logger): Promise<void> {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  logger.info('MongoDB connected');
}

export async function pingDatabase(): Promise<void> {
  if (!mongoose.connection.db) throw new Error('MongoDB is not connected');
  await mongoose.connection.db.admin().ping();
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
