import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../utils/app-error';

/** Returns checked input, or answers 422 with the fields that need attention. */
export function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const details = result.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', details);
}

/** Replaces req.body with the parsed result, so handlers only see checked input. */
export function validateBody<T>(schema: ZodType<T>): RequestHandler<unknown, unknown, T> {
  return (req, _res, next) => {
    req.body = parseInput(schema, req.body);
    next();
  };
}
