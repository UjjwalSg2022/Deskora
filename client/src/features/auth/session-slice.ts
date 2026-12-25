import type { RefreshResult } from '@deskora/shared';
import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { userIdOf } from '../../utils/access-token';

/** Why nobody is signed in. Only `expired` deserves a notice on the login page. */
export type SignedOutReason = 'never' | 'expired' | 'logout';

export interface SessionState {
  /** `starting` until the first refresh shows whether this browser has a session. */
  status: 'starting' | 'signedIn' | 'signedOut';
  /** Lives in memory only, so it is gone after a reload and never reaches storage. */
  accessToken: string | null;
  userId: string | null;
  workspaceId: string | null;
  reason: SignedOutReason;
}

const initialState: SessionState = {
  status: 'starting',
  accessToken: null,
  userId: null,
  workspaceId: null,
  reason: 'never',
};

const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    signedIn: (_state, { payload }: PayloadAction<RefreshResult>): SessionState => ({
      status: 'signedIn',
      accessToken: payload.accessToken,
      userId: userIdOf(payload.accessToken),
      workspaceId: payload.activeWorkspaceId,
      reason: 'never',
    }),
    signedOut: (_state, { payload }: PayloadAction<SignedOutReason>): SessionState => ({
      ...initialState,
      status: 'signedOut',
      reason: payload,
    }),
  },
});

export const { signedIn, signedOut } = sessionSlice.actions;
export const sessionReducer = sessionSlice.reducer;
