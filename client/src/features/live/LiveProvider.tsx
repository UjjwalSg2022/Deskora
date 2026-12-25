import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useAppStore } from '../../hooks/store';
import { useWorkspace } from '../workspace/workspace-context';
import { createLive } from './live';
import { LiveContext } from './live-context';

/** Opens one connection for each tab. Another workspace starts with a new one. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { workspace } = useWorkspace();
  return (
    <Connection key={workspace.id} organizationId={workspace.id}>
      {children}
    </Connection>
  );
}

function Connection({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const store = useAppStore();
  const [live] = useState(() => createLive(store, organizationId));
  const status = useSyncExternalStore(live.subscribe, live.status);
  useEffect(() => {
    live.start();
    return live.stop;
  }, [live]);
  const value = useMemo(() => ({ status, socket: live.socket }), [status, live]);
  return <LiveContext value={value}>{children}</LiveContext>;
}
