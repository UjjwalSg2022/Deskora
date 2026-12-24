import type { ErrorCode } from './error-codes';

export const API_PREFIX = '/api/v1';

/** Every successful response has this shape. */
export interface ApiSuccess<T> {
  data: T;
}

/** A list that is read page by page. */
export interface ApiPage<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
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
