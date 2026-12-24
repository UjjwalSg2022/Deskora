import type { ApiErrorBody } from '@deskora/shared';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError } from '../utils/app-error';

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError('NOT_FOUND', 'This resource does not exist.'));
};

/** Translates errors thrown by Express itself, such as a body that is not valid JSON. */
function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  const status = error instanceof Error && 'status' in error ? error.status : undefined;
  if (status === 413) return new AppError('PAYLOAD_TOO_LARGE', 'The request is too large.');
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return new AppError('MALFORMED_REQUEST', 'The request could not be read.');
  }
  return new AppError('INTERNAL_ERROR', 'Something went wrong. Please try again.');
}

/** The only place that writes an error response. Express needs all four parameters. */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const appError = toAppError(error);
  // The stack trace goes to the log only. The client gets the request ID to quote.
  if (appError.code === 'INTERNAL_ERROR') req.log.error({ err: error }, 'Unhandled error');

  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details && { details: appError.details }),
      // requestLogger always generates a string.
      requestId: req.id as string,
    },
  };
  res.status(appError.status).json(body);
};
