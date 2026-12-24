import { ERROR_STATUS, type ApiErrorDetail, type ErrorCode } from '@deskora/shared';

/** An expected failure. Its message is sent to the client, so keep it safe to show. */
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
    this.status = ERROR_STATUS[code];
  }
}
