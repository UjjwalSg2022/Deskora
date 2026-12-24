import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../utils/app-error';

/** Replaces req.body with the parsed result, so handlers only see checked input. */
export function validateBody<T>(schema: ZodType<T>): RequestHandler<unknown, unknown, T> {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', details);
    }
    req.body = result.data;
    next();
  };
}
