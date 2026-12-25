import type { PortalRefreshResult } from '@deskora/shared';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { userIdOf } from '../../utils/access-token';
import type { SignedOutReason } from '../auth/session-slice';

export interface PortalSessionState {
  /** `starting` until the first refresh shows whether this browser has a session here. */
  status: 'starting' | 'signedIn' | 'signedOut';
  slug: string;
  /** Lives in memory only, like the token of staff. */
  accessToken: string | null;
  customerId: string | null;
  reason: SignedOutReason;
}

export const startingSession = (slug: string): PortalSessionState => ({
  status: 'starting',
  slug,
  accessToken: null,
  customerId: null,
  reason: 'never',
});

/** The session of a customer. It has nothing to do with a session of staff in this browser. */
const portalSessionSlice = createSlice({
  name: 'portalSession',
  initialState: startingSession(''),
  reducers: {
    customerSignedIn: (state, { payload }: PayloadAction<PortalRefreshResult>) => ({
      ...startingSession(state.slug),
      status: 'signedIn' as const,
      accessToken: payload.accessToken,
      customerId: userIdOf(payload.accessToken),
    }),
    customerSignedOut: (state, { payload }: PayloadAction<SignedOutReason>) => ({
      ...startingSession(state.slug),
      status: 'signedOut' as const,
      reason: payload,
    }),
  },
});

export const { customerSignedIn, customerSignedOut } = portalSessionSlice.actions;
export const portalSessionReducer = portalSessionSlice.reducer;

export const portalSessionOf = (api: { getState: () => unknown }): PortalSessionState =>
  (api.getState() as { portalSession: PortalSessionState }).portalSession;
