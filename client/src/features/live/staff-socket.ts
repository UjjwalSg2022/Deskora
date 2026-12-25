import {
  SOCKET_PATH,
  STAFF_NAMESPACE,
  type StaffClientEvents,
  type StaffServerEvents,
} from '@deskora/shared';
import { io, type Socket } from 'socket.io-client';
import { socketOrigin } from '../../services/authorized-query';

export type StaffSocket = Socket<StaffServerEvents, StaffClientEvents>;

/** Asks for the token again on every attempt, because it may have been renewed. */
export const createStaffSocket = (tokenNow: () => string | null): StaffSocket =>
  io(`${socketOrigin}${STAFF_NAMESPACE}`, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    autoConnect: false,
    // Another workspace gets its own connection.
    forceNew: true,
    reconnectionDelayMax: 30_000,
    auth: (send) => send({ token: tokenNow() }),
  });
