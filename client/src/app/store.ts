import { configureStore, isRejectedWithValue, type Middleware } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import { sessionReducer, type SessionState } from '../features/auth/session-slice';
import { draftReducer } from '../features/conversations/draft-slice';
import { baseApi } from '../services/base-api';
import { hasCode } from '../services/api-error';
import { toastReducer } from '../components/ui/toast-slice';

/** Loaded data belongs to one person in one workspace. When either changes, it is dropped. */
const dropDataOfOthers: Middleware = (api) => (next) => (action) => {
  const session = () => (api.getState() as { session: SessionState }).session;
  const before = session();
  const result = next(action);
  const after = session();
  if (before.userId !== after.userId || before.workspaceId !== after.workspaceId) {
    api.dispatch(baseApi.util.resetApiState());
  }
  return result;
};

/** A refused request can mean that the person's role changed, so their rights are read again. */
const noticeLostAccess: Middleware = (api) => (next) => (action) => {
  const result = next(action);
  if (
    isRejectedWithValue(action) &&
    hasCode(action.payload, 'WORKSPACE_ACCESS_DENIED', 'WORKSPACE_READ_ONLY', 'FORBIDDEN')
  ) {
    api.dispatch(baseApi.util.invalidateTags(['Me']));
  }
  return result;
};

export function createStore() {
  const store = configureStore({
    reducer: {
      [baseApi.reducerPath]: baseApi.reducer,
      session: sessionReducer,
      drafts: draftReducer,
      toasts: toastReducer,
    },
    middleware: (getDefault) =>
      getDefault().concat(baseApi.middleware, dropDataOfOthers, noticeLostAccess),
  });
  // Pauses polling in hidden tabs and allows refetching on reconnect.
  setupListeners(store.dispatch);
  return store;
}

export type AppStore = ReturnType<typeof createStore>;
export type RootState = ReturnType<AppStore['getState']>;
export type AppDispatch = AppStore['dispatch'];
