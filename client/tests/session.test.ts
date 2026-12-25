import { CLIENT_HEADER } from '@deskora/shared';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { createStore } from '../src/app/store';
import { signedIn } from '../src/features/auth/session-slice';
import { baseApi } from '../src/services/base-api';
import { apiServer } from './api-server';
import { fail, idOf, ok, tokenFor, url } from './support';

const ASHA = idOf(1);
const RAVI = idOf(2);
const ACME = idOf(31);
const BETA = idOf(32);
const OLD = tokenFor(ASHA, { note: 'old' });
const NEW = tokenFor(ASHA, { note: 'new' });

const api = baseApi.injectEndpoints({
  endpoints: (build) => ({
    read: build.query<unknown, string>({ query: (path) => path }),
    write: build.mutation<unknown, string>({ query: (path) => ({ url: path, method: 'POST' }) }),
  }),
});

function signedInStore() {
  const store = createStore();
  store.dispatch(signedIn({ accessToken: OLD, activeWorkspaceId: ACME }));
  return store;
}

/** An API whose old token has expired. Records what it was asked. */
function expiredToken(refreshed: { accessToken: string; activeWorkspaceId: string }) {
  const seen = { refreshes: [] as unknown[], tokens: [] as (string | null)[] };
  const answer = ({ request }: { request: Request }) => {
    const token = request.headers.get('Authorization');
    seen.tokens.push(token);
    return token === `Bearer ${OLD}` ? fail(401, 'UNAUTHENTICATED') : ok('fine');
  };
  apiServer.use(
    http.post(url('/auth/refresh'), async ({ request }) => {
      seen.refreshes.push(await request.json());
      expect(request.headers.get(CLIENT_HEADER)).toBe('web');
      return ok(refreshed);
    }),
    http.get(url('/one'), answer),
    http.get(url('/two'), answer),
    http.post(url('/change'), answer),
  );
  return seen;
}

describe('an expired access token', () => {
  it('is replaced once for all requests, and each request is sent again', async () => {
    const seen = expiredToken({ accessToken: NEW, activeWorkspaceId: ACME });
    const store = signedInStore();
    const results = await Promise.all([
      store.dispatch(api.endpoints.read.initiate('/one')),
      store.dispatch(api.endpoints.read.initiate('/two')),
    ]);
    expect(results.every(({ isSuccess }) => isSuccess)).toBe(true);
    // The refresh names the workspace, so another tab cannot move this one.
    expect(seen.refreshes).toEqual([{ organizationId: ACME }]);
    expect(seen.tokens.filter((token) => token === `Bearer ${NEW}`)).toHaveLength(2);
  });

  it.each([
    ['person', { accessToken: tokenFor(RAVI), activeWorkspaceId: ACME }],
    ['workspace', { accessToken: NEW, activeWorkspaceId: BETA }],
  ])('never repeats a change for another %s', async (_what, refreshed) => {
    const seen = expiredToken(refreshed);
    const store = signedInStore();
    const { error } = await store.dispatch(api.endpoints.write.initiate('/change'));
    expect(error).toBeDefined();
    expect(seen.tokens).toEqual([`Bearer ${OLD}`]);
  });

  it('gives up after one try', async () => {
    let calls = 0;
    apiServer.use(
      http.post(url('/auth/refresh'), () => ok({ accessToken: NEW, activeWorkspaceId: ACME })),
      http.get(url('/one'), () => {
        calls += 1;
        return fail(401, 'UNAUTHENTICATED');
      }),
    );
    const { error } = await signedInStore().dispatch(api.endpoints.read.initiate('/one'));
    expect(error).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(calls).toBe(2);
  });

  it('ends the session when the refresh is refused', async () => {
    apiServer.use(
      http.post(url('/auth/refresh'), () => fail(401, 'REFRESH_INVALID')),
      http.get(url('/one'), () => fail(401, 'UNAUTHENTICATED')),
    );
    const store = signedInStore();
    await store.dispatch(api.endpoints.read.initiate('/one'));
    expect(store.getState().session).toMatchObject({ status: 'signedOut', reason: 'expired' });
    expect(store.getState().session.accessToken).toBeNull();
  });

  it('keeps the session when only the connection is lost', async () => {
    apiServer.use(
      http.post(url('/auth/refresh'), () => HttpResponse.error()),
      http.get(url('/one'), () => fail(401, 'UNAUTHENTICATED')),
    );
    const store = signedInStore();
    const { error } = await store.dispatch(api.endpoints.read.initiate('/one'));
    expect(error).toMatchObject({ code: 'NETWORK_ERROR' });
    expect(store.getState().session.status).toBe('signedIn');
  });
});

describe('loaded data', () => {
  const load = async () => {
    apiServer.use(http.get(url('/one'), () => ok('secret of Acme')));
    const store = signedInStore();
    await store.dispatch(api.endpoints.read.initiate('/one'));
    expect(JSON.stringify(store.getState())).toContain('secret of Acme');
    return store;
  };

  it('is dropped when the workspace or the person changes', async () => {
    for (const next of [
      { accessToken: NEW, activeWorkspaceId: BETA },
      { accessToken: tokenFor(RAVI), activeWorkspaceId: ACME },
    ]) {
      const store = await load();
      store.dispatch(signedIn(next));
      expect(JSON.stringify(store.getState())).not.toContain('secret of Acme');
    }
  });

  it('stays when only the token is new', async () => {
    const store = await load();
    store.dispatch(signedIn({ accessToken: NEW, activeWorkspaceId: ACME }));
    expect(JSON.stringify(store.getState())).toContain('secret of Acme');
  });
});
