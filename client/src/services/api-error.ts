import type { ApiErrorBody, ApiErrorDetail, ErrorCode } from '@deskora/shared';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';

/** Every failed request reaches the screens in this shape, whatever went wrong. */
export interface ApiError {
  code: ErrorCode | 'NETWORK_ERROR';
  message: string;
  details: ApiErrorDetail[];
}

export const NETWORK_ERROR: ApiError = {
  code: 'NETWORK_ERROR',
  message: 'Deskora could not be reached. Check your connection and try again.',
  details: [],
};

const hasErrorBody = (data: unknown): data is ApiErrorBody =>
  typeof data === 'object' && data !== null && 'error' in data;

export function toApiError({ status, data }: FetchBaseQueryError): ApiError {
  if (hasErrorBody(data)) {
    const { code, message, details = [] } = data.error;
    return { code, message, details };
  }
  if (typeof status === 'number') {
    // A proxy answered, not our API.
    return { code: 'SERVICE_UNAVAILABLE', message: NETWORK_ERROR.message, details: [] };
  }
  return NETWORK_ERROR;
}

export const isApiError = (error: unknown): error is ApiError =>
  typeof error === 'object' && error !== null && 'code' in error && 'details' in error;

export const messageOf = (error: unknown): string =>
  isApiError(error) ? error.message : 'Something went wrong. Please try again.';

export const hasCode = (error: unknown, ...codes: ApiError['code'][]): boolean =>
  isApiError(error) && codes.includes(error.code);
