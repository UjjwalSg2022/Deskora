import type { Request, RequestHandler } from 'express';
import type { AccessTokens } from '../modules/auth/access-token';
import * as sessions from '../modules/auth/session.service';
import { AppError } from '../utils/app-error';

export interface AuthContext {
  userId: string;
  sessionId: string;
}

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

/** The token proves who is asking. The session lookup makes logout take effect at once. */
export function authenticate(accessTokens: AccessTokens): RequestHandler {
  return async (req, _res, next) => {
    const token = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '')?.[1];
    const claims = token && (await accessTokens.verify(token));
    if (!claims || !(await sessions.isActive(claims.sessionId, claims.userId))) {
      throw unauthenticated();
    }
    req.auth = claims;
    next();
  };
}

/** For handlers behind authenticate(). */
export function authOf(req: Pick<Request, 'auth'>): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}
