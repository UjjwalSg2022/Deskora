import type { ConnectionRefusal, ErrorCode } from '@deskora/shared';
import type { Socket } from 'socket.io-client';
import { lifetimeOf } from '../../utils/access-token';

/** `paused` only after a while, so that a short gap does not flash a notice. */
export type LiveStatus = 'starting' | 'live' | 'paused';

export interface Live<S> {
  socket: S;
  start: () => void;
  stop: () => void;
  status: () => LiveStatus;
  subscribe: (onChange: () => void) => () => void;
}

interface ConnectionOptions<S> {
  socket: S;
  /** Null when this connection is no longer the one of the session. */
  tokenNow: () => string | null;
  renewToken: () => Promise<unknown>;
  /** Calls back when the session may have changed. Returns how to stop. */
  watchSession: (onChange: () => void) => () => void;
  /** Loads what may have changed while nobody was listening. */
  onConnected: (isAgain: boolean) => void;
  /** The server ended the connection, or refuses it because the access is gone. */
  onAccessChanged: () => void;
  noAccess: ErrorCode;
  onStop: () => void;
}

const PAUSED_AFTER_MS = 5_000;
const RENEW_BEFORE_END_MS = 60_000;
const STABLE_AFTER_MS = 10_000;
const MAX_RETRY_MS = 30_000;

/**
 * Keeps one live connection open, for staff or for a customer. It keeps the access token
 * fresh, opens again after the server closed it, and reports the gaps.
 */
export function keepConnected<S extends Socket>(options: ConnectionOptions<S>): Live<S> {
  const { tokenNow, renewToken } = options;
  // Both channels have these events. TypeScript cannot see that through a type parameter.
  const socket = options.socket as unknown as Socket;

  const watchers = new Set<() => void>();
  let status: LiveStatus = 'starting';
  const setStatus = (next: LiveStatus) => {
    if (status === next) return;
    status = next;
    for (const notify of watchers) notify();
  };

  const timers: Partial<Record<'paused' | 'renew' | 'retry' | 'stable', number>> = {};
  const later = (name: keyof typeof timers, ms: number, run: () => void) => {
    window.clearTimeout(timers[name]);
    timers[name] = window.setTimeout(run, ms);
  };

  let running = false;
  let attempts = 0;
  let wasConnected = false;

  const noteGap = () => later('paused', PAUSED_AFTER_MS, () => setStatus('paused'));

  /** The random part keeps a whole company from coming back in the same moment. */
  function retry(): void {
    if (!running) return;
    const wait = Math.min(MAX_RETRY_MS, 500 * 2 ** attempts) * (0.5 + Math.random() / 2);
    attempts += 1;
    later('retry', wait, () => socket.connect());
  }

  function planRenewal(token: string | null): void {
    const lifetime = token && lifetimeOf(token);
    if (!lifetime) return;
    const wait = Math.max(lifetime - RENEW_BEFORE_END_MS, lifetime / 2);
    later('renew', wait, () => void renewToken());
  }

  socket.on('connect', () => {
    window.clearTimeout(timers.paused);
    setStatus('live');
    later('stable', STABLE_AFTER_MS, () => (attempts = 0));
    // Whatever happened before this moment was not announced to this tab.
    options.onConnected(wasConnected);
    wasConnected = true;
  });

  socket.on('disconnect', (reason) => {
    window.clearTimeout(timers.stable);
    if (!running) return;
    noteGap();
    if (reason !== 'io server disconnect') return;
    // The access has changed or the token has ended. Socket.io does not try again by itself.
    options.onAccessChanged();
    retry();
  });

  socket.on('connect_error', (error) => {
    // The network failed, and Socket.io tries again by itself.
    if (socket.active) return;
    const { data } = error as Error & { data?: ConnectionRefusal };
    if (data?.code === 'UNAUTHENTICATED') {
      void renewToken().finally(retry);
      return;
    }
    if (data?.code === options.noAccess) options.onAccessChanged();
    retry();
  });

  let knownToken: string | null = null;
  function onSessionChange(): void {
    const token = tokenNow();
    if (token === knownToken || token === null) return;
    knownToken = token;
    planRenewal(token);
    // If the server refuses it, it ends the connection, and that is handled above.
    if (socket.connected) socket.emit('auth.refresh', { token }, () => undefined);
  }
  let unwatch: (() => void) | undefined;

  return {
    socket: options.socket,
    start() {
      running = true;
      knownToken = tokenNow();
      planRenewal(knownToken);
      unwatch = options.watchSession(onSessionChange);
      noteGap();
      socket.connect();
    },
    stop() {
      running = false;
      unwatch?.();
      options.onStop();
      for (const timer of Object.values(timers)) window.clearTimeout(timer);
      socket.disconnect();
    },
    status: () => status,
    subscribe(onChange) {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
  };
}
