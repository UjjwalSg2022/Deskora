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

/** A list where new items keep arriving. The cursor marks where the next part starts. */
export interface ApiCursorPage<T> {
  data: T[];
  meta: { nextCursor: string | null; hasMore: boolean };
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
