import type { ErrorCode } from './error-codes';

export const API_PREFIX = '/api/v1';

/** Every successful response has this shape. */
export interface ApiSuccess<T> {
  data: T;
}

export interface ApiErrorDetail {
  path: string;
  message: string;
}

/** Every failed response has this shape. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: ApiErrorDetail[];
    requestId: string;
  };
}

export interface HealthStatus {
  status: 'ok';
}
