import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { createPortalLive, PortalLiveContext } from './portal-live';
import { usePortalSelector, usePortalStore } from './portal-store';

const watchNothing = () => () => undefined;
const notConnected = () => 'starting' as const;

/** Opens a connection when a customer logs in, and closes it when they log out. */
export function PortalLiveProvider({ children }: { children: ReactNode }) {
  const store = usePortalStore();
  const customerId = usePortalSelector((state) => state.portalSession.customerId);
  const live = useMemo(
    () => (customerId ? createPortalLive(store, customerId) : null),
    [store, customerId],
  );
  const status = useSyncExternalStore(
    live?.subscribe ?? watchNothing,
    live?.status ?? notConnected,
  );
  useEffect(() => {
    live?.start();
    return live?.stop;
  }, [live]);
  const value = useMemo(() => ({ status, socket: live?.socket ?? null }), [status, live]);
  return <PortalLiveContext value={value}>{children}</PortalLiveContext>;
}
