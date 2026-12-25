import { createContext, useContext } from 'react';
import type { LiveStatus } from './connection';
import type { StaffSocket } from './staff-socket';

export interface LiveConnection {
  status: LiveStatus;
  socket: StaffSocket;
}

export const LiveContext = createContext<LiveConnection | null>(null);

/** For pages below LiveProvider. */
export function useLive(): LiveConnection {
  const live = useContext(LiveContext);
  if (!live) throw new Error('useLive() needs a page below LiveProvider');
  return live;
}

/**
 * How often a page asks for news by itself. With a live connection that is only a safety
 * net, and without one it is the only way to hear about changes.
 */
export function usePolling() {
  const { status } = useLive();
  return {
    pollingInterval: status === 'live' ? 5 * 60_000 : 30_000,
    skipPollingIfUnfocused: true,
  };
}
