import { pino, type DestinationStream, type Logger } from 'pino';
import type { Env } from './env';

const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...['password', 'currentPassword', 'newPassword', 'token', 'accessToken', 'refreshToken'].flatMap(
    (key) => [key, `*.${key}`],
  ),
];

export function createLogger(
  env: Pick<Env, 'NODE_ENV' | 'LOG_LEVEL'>,
  destination?: DestinationStream,
): Logger {
  const options = {
    level: env.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
  };
  if (destination) return pino(options, destination);

  // Readable lines in development, structured JSON everywhere else.
  return pino(
    env.NODE_ENV === 'development'
      ? { ...options, transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname' } } }
      : options,
  );
}
