import { API_PREFIX } from '@deskora/shared';
import { parseCookie } from 'cookie';
import type { CookieOptions, Request, Response } from 'express';
import type { RefreshToken } from './session.service';

const NAME = 'deskora_refresh';

export type RefreshCookie = ReturnType<typeof createRefreshCookie>;

/** `secure` is off only in local development, where there is no HTTPS. */
export const createRefreshCookie = ({ secure }: { secure: boolean }) => refreshCookie(secure, '');

/** Each portal has its own, so one browser can be signed in to several. */
export const createPortalCookie = ({ secure, orgSlug }: { secure: boolean; orgSlug: string }) =>
  refreshCookie(secure, `/portal/${orgSlug}`);

function refreshCookie(secure: boolean, area: string) {
  const options: CookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    // The browser sends it to the auth routes of this area and nowhere else.
    path: `${API_PREFIX}${area}/auth`,
  };
  return {
    read: (req: Pick<Request, 'get'>) => parseCookie(req.get('Cookie') ?? '')[NAME],
    set: (res: Response, token: RefreshToken) =>
      void res.cookie(NAME, token.value, { ...options, expires: token.expiresAt }),
    clear: (res: Response) => void res.clearCookie(NAME, options),
  };
}
