import type { Request, RequestHandler } from 'express';
import type { AccessClaims, AccessTokens } from '../modules/auth/access-token';
import * as sessions from '../modules/auth/session.service';
import { AppError } from '../utils/app-error';

export type AuthContext = AccessClaims;

declare global {
  // Express offers no other way to add a typed field to every request.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Please log in to continue.');

export const bearerToken = (req: Pick<Request, 'get'>): string | undefined =>
  /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];

/** The token proves who is asking. The session lookup makes logout take effect at once. */
export function authenticate(accessTokens: AccessTokens): RequestHandler {
  return async (req, _res, next) => {
    const token = bearerToken(req);
    const claims = token && (await accessTokens.verify(token));
    if (!claims || !(await sessions.isActive(claims.sessionId, claims.userId))) {
      throw unauthenticated();
    }
    req.auth = claims;
    next();
  };
}

/** For routes that also work without signing in. A token that is sent must still be valid. */
export function authenticateIfPresent(accessTokens: AccessTokens): RequestHandler {
  const required = authenticate(accessTokens);
  return (req, res, next) => (req.get('Authorization') ? required(req, res, next) : next());
}

/** For handlers behind authenticate(). */
export function authOf(req: Pick<Request, 'auth'>): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}
