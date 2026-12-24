import { mongo } from 'mongoose';

/** True when a unique index refused a write. */
export const isDuplicateKey = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11_000;
