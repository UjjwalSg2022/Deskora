import type { RefreshResult } from '@deskora/shared';
import type { BaseQueryApi } from '@reduxjs/toolkit/query';
import { signedIn, signedOut, type SessionState } from '../features/auth/session-slice';
import { createAuthorizedQuery } from './authorized-query';

const sessionOf = (api: Pick<BaseQueryApi, 'getState'>) =>
  (api.getState() as { session: SessionState }).session;

/** Requests of staff. */
export const { baseQuery, refreshSession } = createAuthorizedQuery<RefreshResult>({
  sessionOf: (api) => {
    const { status, accessToken, userId, workspaceId } = sessionOf(api);
    return { isSignedIn: status === 'signedIn', accessToken, identity: `${userId}/${workspaceId}` };
  },
  lockOf: () => 'deskora-refresh',
  // Naming the workspace keeps this tab in it, whatever other tabs have open.
  refreshBody: (api) => {
    const { workspaceId } = sessionOf(api);
    return workspaceId ? { organizationId: workspaceId } : {};
  },
  onRefreshed: (api, result) => void api.dispatch(signedIn(result)),
  onEnded: (api) =>
    void api.dispatch(signedOut(sessionOf(api).status === 'signedIn' ? 'expired' : 'never')),
});
