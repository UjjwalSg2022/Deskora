import { configureStore, type Middleware } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { toastReducer } from '../../components/ui/toast-slice';
import { helpApi } from './help-api';
import { portalApi } from './portal-api';
import { portalSessionOf, portalSessionReducer, startingSession } from './portal-session';

/** Loaded data belongs to one customer. The help center belongs to everyone, so it stays. */
const dropDataOfOthers: Middleware = (api) => (next) => (action) => {
  const before = portalSessionOf(api).customerId;
  const result = next(action);
  if (before !== portalSessionOf(api).customerId) api.dispatch(portalApi.util.resetApiState());
  return result;
};

/**
 * Each portal has a store of its own. So nothing of a customer can end up in the staff app,
 * or in the portal of another company, although all of them run in one browser.
 */
export function createPortalStore(slug: string) {
  const store = configureStore({
    reducer: {
      [helpApi.reducerPath]: helpApi.reducer,
      [portalApi.reducerPath]: portalApi.reducer,
      portalSession: portalSessionReducer,
      toasts: toastReducer,
    },
    preloadedState: { portalSession: startingSession(slug) },
    middleware: (getDefault) =>
      getDefault().concat(helpApi.middleware, portalApi.middleware, dropDataOfOthers),
  });
  setupListeners(store.dispatch);
  return store;
}

export type PortalStore = ReturnType<typeof createPortalStore>;
export type PortalDispatch = PortalStore['dispatch'];
export const usePortalDispatch = useDispatch.withTypes<PortalDispatch>();
export const usePortalSelector = useSelector.withTypes<ReturnType<PortalStore['getState']>>();
export const usePortalStore = useStore.withTypes<PortalStore>();
