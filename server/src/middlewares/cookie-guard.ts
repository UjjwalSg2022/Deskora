import { CLIENT_HEADER } from '@deskora/shared';
import type { RequestHandler } from 'express';
import { AppError } from '../utils/app-error';

/**
 * Stops cross-site request forgery on routes that trust a cookie. Another website can
 * make a browser send our cookie, but it cannot fake Origin or add a custom header.
 */
export function cookieGuard(allowedOrigins: string[]): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('Origin');
    if (!origin || !allowedOrigins.includes(origin) || !req.get(CLIENT_HEADER)) {
      throw new AppError('FORBIDDEN', 'This request was not sent by the Deskora app.');
    }
    next();
  };
}
