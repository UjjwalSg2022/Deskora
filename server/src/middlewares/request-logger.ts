import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

/** Gives every request an ID and writes one log line when its response ends. */
export function requestLogger(logger: Logger) {
  return pinoHttp<Request, Response>({
    logger,
    // Always our own ID: one sent by a client could be forged or repeated.
    genReqId: (_req, res) => {
      const id = `req_${randomUUID()}`;
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 500) return 'error';
      return res.statusCode >= 400 ? 'warn' : 'info';
    },
    serializers: {
      // Headers, bodies and query strings can hold secrets or personal data.
      req: (req: { id: string; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        path: req.url.split('?')[0],
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    // Uptime checks call these every few seconds and would bury real traffic.
    autoLogging: { ignore: (req) => req.originalUrl.includes('/health/') },
  });
}
