import {
  PORTAL_NAMESPACE,
  SOCKET_PATH,
  type PortalClientEvents,
  type PortalServerEvents,
} from '@deskora/shared';
import { createContext, useContext } from 'react';
import { io, type Socket } from 'socket.io-client';
import { socketOrigin } from '../../services/authorized-query';
import { keepConnected, type Live, type LiveStatus } from '../live/connection';
import { helpApi } from './help-api';
import { portalApi, portalMessageArrived } from './portal-api';
import type { PortalStore } from './portal-store';

export type PortalSocket = Socket<PortalServerEvents, PortalClientEvents>;

/** The live connection of one customer. Staff use another channel. */
export function createPortalLive(store: PortalStore, customerId: string): Live<PortalSocket> {
  const { dispatch } = store;
  const session = () => store.getState().portalSession;
  const invalidate = (tags: Parameters<typeof portalApi.util.invalidateTags>[0]) =>
    void dispatch(portalApi.util.invalidateTags(tags));

  const socket: PortalSocket = io(`${socketOrigin}${PORTAL_NAMESPACE}`, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    autoConnect: false,
    forceNew: true,
    reconnectionDelayMax: 30_000,
    auth: (send) => send({ token: session().accessToken }),
  });

  socket.on('message.created', (message) => {
    dispatch(portalMessageArrived(message));
    // The first answer also shows who takes care of the ticket.
    invalidate(['TicketList', { type: 'Ticket', id: message.ticketId }]);
  });
  socket.on('ticket.status_changed', ({ ticketId }) =>
    invalidate(['TicketList', { type: 'Ticket', id: ticketId }]),
  );
  socket.on('ticket.read', () => invalidate(['TicketList']));
  socket.on('notification.created', () => invalidate(['Notification']));
  socket.on('notifications.read', () => invalidate(['Notification']));

  return keepConnected({
    socket,
    tokenNow: () => (session().customerId === customerId ? session().accessToken : null),
    renewToken: () =>
      dispatch(portalApi.endpoints.startSession.initiate(undefined, { track: false })),
    watchSession: (onChange) => store.subscribe(onChange),
    onConnected: (isAgain) =>
      invalidate(
        isAgain
          ? ['Ticket', 'TicketList', 'Message', 'Notification']
          : ['TicketList', 'Notification'],
      ),
    // The company may have closed its portal.
    onAccessChanged: () => dispatch(helpApi.util.invalidateTags(['Info'])),
    noAccess: 'NOT_FOUND',
    onStop: () => undefined,
  });
}

/** Null while nobody is signed in. */
export const PortalLiveContext = createContext<{
  status: LiveStatus;
  socket: PortalSocket | null;
}>({ status: 'starting', socket: null });

export const usePortalLive = () => useContext(PortalLiveContext);

/** With a live connection this is only a safety net. */
export function usePortalPolling() {
  const { status } = usePortalLive();
  return {
    pollingInterval: status === 'live' ? 5 * 60_000 : 30_000,
    skipPollingIfUnfocused: true,
  };
}
