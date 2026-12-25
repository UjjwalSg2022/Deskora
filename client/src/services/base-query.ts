import { API_PREFIX, CLIENT_HEADER, type ApiSuccess, type RefreshResult } from '@deskora/shared';
import {
  fetchBaseQuery,
  type BaseQueryApi,
  type BaseQueryFn,
  type FetchArgs,
} from '@reduxjs/toolkit/query';
import { signedIn, signedOut, type SessionState } from '../features/auth/session-slice';
import { hasCode, toApiError, type ApiError } from './api-error';

const apiOrigin = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin;
export const socketOrigin = (import.meta.env.VITE_SOCKET_URL as string | undefined) || apiOrigin;

const SESSION_OVER = ['REFRESH_INVALID', 'REFRESH_REUSED'] as const;

const sessionOf = (api: Pick<BaseQueryApi, 'getState'>) =>
  (api.getState() as { session: SessionState }).session;

const send = fetchBaseQuery({
  baseUrl: `${apiOrigin}${API_PREFIX}`,
  credentials: 'include',
  prepareHeaders: (headers, api) => {
    const { accessToken } = sessionOf(api);
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    // Refresh and logout trust a cookie, so they need this proof that our app is asking.
    headers.set(CLIENT_HEADER, 'web');
    return headers;
  },
});

/** Other tabs share the refresh cookie, so only one tab at a time may swap it. */
const oneTabAtATime = (work: () => Promise<ApiError | null>): Promise<ApiError | null> =>
  'locks' in navigator ? navigator.locks.request('deskora-refresh', work) : work();

let running: Promise<ApiError | null> | null = null;

/**
 * Swaps the refresh cookie for a new access token. Requests that fail together share one
 * refresh. Returns the error, or null if the session goes on.
 */
export function refreshSession(api: BaseQueryApi): Promise<ApiError | null> {
  running ??= oneTabAtATime(async () => {
    const { status, workspaceId } = sessionOf(api);
    // Naming the workspace keeps this tab in it, whatever other tabs have open.
    const body = workspaceId ? { organizationId: workspaceId } : {};
    const { data, error } = await send({ url: '/auth/refresh', method: 'POST', body }, api, {});
    if (!error) {
      api.dispatch(signedIn((data as ApiSuccess<RefreshResult>).data));
      return null;
    }
    const problem = toApiError(error);
    // Only a clear "no" ends the session. A lost connection does not.
    if (hasCode(problem, ...SESSION_OVER)) {
      api.dispatch(signedOut(status === 'signedIn' ? 'expired' : 'never'));
    }
    return problem;
  }).finally(() => {
    running = null;
  });
  return running;
}

/** Sends a request. If the access token has expired, gets a new one and tries once more. */
export const baseQuery: BaseQueryFn<string | FetchArgs, unknown, ApiError> = async (
  args,
  api,
  extra,
) => {
  const before = sessionOf(api);
  const first = await send(args, api, extra);
  if (!first.error) return { data: first.data };

  const error = toApiError(first.error);
  if (!hasCode(error, 'UNAUTHENTICATED') || before.status !== 'signedIn') return { error };

  // Another request may have refreshed the token while this one was on its way.
  if (sessionOf(api).accessToken === before.accessToken) {
    const problem = await refreshSession(api);
    if (problem) return { error: hasCode(problem, ...SESSION_OVER) ? error : problem };
  }

  // The request was meant for this person and workspace. Never repeat it for another one.
  const after = sessionOf(api);
  if (after.userId !== before.userId || after.workspaceId !== before.workspaceId) return { error };

  const second = await send(args, api, extra);
  return second.error ? { error: toApiError(second.error) } : { data: second.data };
};
