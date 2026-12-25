import type { ConnectionRefusal } from '@deskora/shared';
import type { AppStore } from '../../app/store';
import { baseApi } from '../../services/base-api';
import { lifetimeOf } from '../../utils/access-token';
import { authApi } from '../auth/auth-api';
import { applyNews } from './apply-news';
import { createStaffSocket, type StaffSocket } from './staff-socket';

/** `paused` only after a while, so that a short gap does not flash a notice. */
export type LiveStatus = 'starting' | 'live' | 'paused';

export interface Live {
  socket: StaffSocket;
  start: () => void;
  stop: () => void;
  status: () => LiveStatus;
  subscribe: (onChange: () => void) => () => void;
}

const PAUSED_AFTER_MS = 5_000;
const RENEW_BEFORE_END_MS = 60_000;
const STABLE_AFTER_MS = 10_000;
const MAX_RETRY_MS = 30_000;

/**
 * The live connection of one tab to one workspace. It keeps the access token fresh, opens
 * again after the server closed it, and loads what was missed in between.
 */
export function createLive(store: AppStore, organizationId: string): Live {
  const { dispatch } = store;
  const session = () => store.getState().session;
  const tokenNow = () => session().accessToken;
  const socket = createStaffSocket(tokenNow);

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

  const renewToken = () =>
    dispatch(authApi.endpoints.startSession.initiate(undefined, { track: false }));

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
    dispatch(
      baseApi.util.invalidateTags(
        wasConnected
          ? ['Ticket', 'TicketList', 'Activity', 'Message', 'Member', 'Notification']
          : ['TicketList', 'Member', 'Notification'],
      ),
    );
    wasConnected = true;
  });

  socket.on('disconnect', (reason) => {
    window.clearTimeout(timers.stable);
    if (!running) return;
    noteGap();
    if (reason !== 'io server disconnect') return;
    // The access has changed or the token has ended. Socket.io does not try again by itself.
    dispatch(baseApi.util.invalidateTags(['Me']));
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
    if (data?.code === 'WORKSPACE_ACCESS_DENIED') {
      dispatch(baseApi.util.invalidateTags(['Me']));
    }
    retry();
  });

  const news = applyNews(socket, store);

  let knownToken: string | null = null;
  function onStoreChange(): void {
    const { accessToken, workspaceId } = session();
    if (accessToken === knownToken || workspaceId !== organizationId) return;
    knownToken = accessToken;
    planRenewal(accessToken);
    if (accessToken && socket.connected) {
      // If the server refuses it, it ends the connection, and that is handled above.
      socket.emit('auth.refresh', { token: accessToken }, () => undefined);
    }
  }
  let unsubscribe: (() => void) | undefined;

  return {
    socket,
    start() {
      running = true;
      knownToken = tokenNow();
      planRenewal(knownToken);
      unsubscribe = store.subscribe(onStoreChange);
      noteGap();
      socket.connect();
    },
    stop() {
      running = false;
      unsubscribe?.();
      news.stop();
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
