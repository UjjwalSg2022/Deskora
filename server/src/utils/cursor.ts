import mongoose, { Types } from 'mongoose';
import { AppError } from './app-error';
import { isObjectId } from './object-id';

/** A place in a list that is sorted by time, newest first. */
export interface Position {
  createdAt: Date;
  id: string;
}

const encodeCursor = ({ createdAt, id }: Position) =>
  Buffer.from(`${createdAt.getTime()}.${id}`).toString('base64url');

export function decodeCursor(cursor: string): Position {
  const [time, id] = Buffer.from(cursor, 'base64url').toString().split('.');
  const createdAt = new Date(Number(time));
  if (!isObjectId(id) || Number.isNaN(createdAt.getTime())) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', [
      { path: 'cursor', message: 'This cursor is not valid.' },
    ]);
  }
  return { createdAt, id };
}

/** The part of a filter that finds what comes after this place. */
export const olderThan = ({ createdAt, id }: Position) => ({
  $or: [
    { createdAt: mongoose.trusted({ $lt: createdAt }) },
    { createdAt, _id: mongoose.trusted({ $lt: new Types.ObjectId(id) }) },
  ],
});

/** Cuts a list that was read with one extra item, which shows whether there is more. */
export function toCursorPage<T extends Position>(found: T[], limit: number) {
  const items = found.slice(0, limit);
  const last = items.at(-1);
  const hasMore = found.length > limit;
  return { items, meta: { nextCursor: hasMore && last ? encodeCursor(last) : null, hasMore } };
}
