import { API_PREFIX } from '@deskora/shared';
import { parseCookie } from 'cookie';
import type { CookieOptions, Request, Response } from 'express';
import type { RefreshToken } from './session.service';

const NAME = 'deskora_refresh';

export type RefreshCookie = ReturnType<typeof createRefreshCookie>;

/** `secure` is off only in local development, where there is no HTTPS. */
export function createRefreshCookie({ secure }: { secure: boolean }) {
  const options: CookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    // The browser sends it to the auth routes and nowhere else.
    path: `${API_PREFIX}/auth`,
  };
  return {
    read: (req: Pick<Request, 'get'>) => parseCookie(req.get('Cookie') ?? '')[NAME],
    set: (res: Response, token: RefreshToken) =>
      void res.cookie(NAME, token.value, { ...options, expires: token.expiresAt }),
    clear: (res: Response) => void res.clearCookie(NAME, options),
  };
}
