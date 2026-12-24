import { AppError } from './app-error';

export const isObjectId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);

/** An ID from a URL. A malformed one cannot exist, so the answer is the same 404. */
export function pathId(value: string | string[] | undefined): string {
  if (!isObjectId(value)) throw new AppError('NOT_FOUND', 'This resource does not exist.');
  return value;
}
