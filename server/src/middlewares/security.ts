import cors from 'cors';
import type { RequestHandler } from 'express';
import helmet from 'helmet';

export function securityMiddleware(allowedOrigins: string[]): RequestHandler[] {
  return [
    helmet({
      // This server returns JSON only, so a browser may load nothing from it.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
    }),
    cors({
      origin: allowedOrigins,
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
      maxAge: 600,
    }),
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'private, no-store');
      next();
    },
  ];
}
