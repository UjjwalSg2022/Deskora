import { API_PREFIX, CLIENT_HEADER } from '@deskora/shared';
import {
  fetchBaseQuery,
  type BaseQueryApi,
  type BaseQueryFn,
  type FetchArgs,
} from '@reduxjs/toolkit/query';
import { hasCode, toApiError, type ApiError } from './api-error';

export const apiOrigin =
  (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin;
export const socketOrigin = (import.meta.env.VITE_SOCKET_URL as string | undefined) || apiOrigin;

const SESSION_OVER = ['REFRESH_INVALID', 'REFRESH_REUSED'] as const;

/** Who is signed in. Staff and customers each have their own. */
export interface QuerySession {
  isSignedIn: boolean;
  accessToken: string | null;
  /** The person and the place. A request is never repeated for another one. */
  identity: string;
}

type Api = Pick<BaseQueryApi, 'getState' | 'dispatch'>;

interface AuthorizedQueryOptions<T> {
  sessionOf: (api: Api) => QuerySession;
  /** What stands before every address, for example the portal. */
  prefixOf?: (api: Api) => string;
  /** Other tabs share the refresh cookie, so only one tab at a time may swap it. */
  lockOf: (api: Api) => string;
  refreshBody?: (api: Api) => object;
  onRefreshed: (api: Api, result: T) => void;
  onEnded: (api: Api) => void;
}

/** Requests with an access token, and the renewal of that token with the refresh cookie. */
export function createAuthorizedQuery<T>(options: AuthorizedQueryOptions<T>) {
  const { sessionOf, prefixOf = () => '', lockOf, refreshBody = () => ({}) } = options;

  const fetchIt = fetchBaseQuery({
    baseUrl: `${apiOrigin}${API_PREFIX}`,
    credentials: 'include',
    prepareHeaders: (headers, api) => {
      const { accessToken } = sessionOf(api as unknown as Api);
      if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
      // Refresh and logout trust a cookie, so they need this proof that our app is asking.
      headers.set(CLIENT_HEADER, 'web');
      return headers;
    },
  });
  const send = (args: string | FetchArgs, api: BaseQueryApi, extra: object = {}) => {
    const request = typeof args === 'string' ? { url: args } : args;
    return fetchIt({ ...request, url: `${prefixOf(api)}${request.url}` }, api, extra);
  };

  const oneTabAtATime = (name: string, work: () => Promise<ApiError | null>) =>
    'locks' in navigator ? navigator.locks.request(name, work) : work();

  /** One for each store. Another portal has its own store, and must not wait for this one. */
  const running = new WeakMap<BaseQueryApi['getState'], Promise<ApiError | null>>();

  /**
   * Swaps the refresh cookie for a new access token. Requests that fail together share one
   * refresh. Returns the error, or null if the session goes on.
   */
  function refreshSession(api: BaseQueryApi): Promise<ApiError | null> {
    const { getState } = api;
    const current = running.get(getState);
    if (current) return current;
    const result = oneTabAtATime(lockOf(api), async () => {
      const request = { url: '/auth/refresh', method: 'POST', body: refreshBody(api) };
      const { data, error } = await send(request, api);
      if (!error) {
        options.onRefreshed(api, (data as { data: T }).data);
        return null;
      }
      const problem = toApiError(error);
      // Only a clear "no" ends the session. A lost connection does not.
      if (hasCode(problem, ...SESSION_OVER)) options.onEnded(api);
      return problem;
    }).finally(() => running.delete(getState));
    running.set(getState, result);
    return result;
  }

  /** Sends a request. If the access token has expired, gets a new one and tries once more. */
  const baseQuery: BaseQueryFn<string | FetchArgs, unknown, ApiError> = async (
    args,
    api,
    extra,
  ) => {
    const before = sessionOf(api);
    const first = await send(args, api, extra);
    if (!first.error) return { data: first.data };

    const error = toApiError(first.error);
    if (!hasCode(error, 'UNAUTHENTICATED') || !before.isSignedIn) return { error };

    // Another request may have refreshed the token while this one was on its way.
    if (sessionOf(api).accessToken === before.accessToken) {
      const problem = await refreshSession(api);
      if (problem) return { error: hasCode(problem, ...SESSION_OVER) ? error : problem };
    }

    if (sessionOf(api).identity !== before.identity) return { error };

    const second = await send(args, api, extra);
    return second.error ? { error: toApiError(second.error) } : { data: second.data };
  };

  return { baseQuery, refreshSession };
}
