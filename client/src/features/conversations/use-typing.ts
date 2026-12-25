import { TYPING_REPEAT_MS } from '@deskora/shared';
import { useEffect, useMemo } from 'react';
import { useLive } from '../live/live-context';
import type { StaffSocket } from '../live/staff-socket';

/** Without a key press for this long, someone has stopped typing. */
const IDLE_MS = 4_000;

function createTyping(socket: StaffSocket, target: { ticketId: string; note: boolean }) {
  let announcedAt: number | null = null;
  let idle: number | undefined;
  const stop = () => {
    window.clearTimeout(idle);
    if (announcedAt === null) return;
    announcedAt = null;
    if (socket.connected) socket.emit('typing.stop', target);
  };
  const typed = () => {
    window.clearTimeout(idle);
    idle = window.setTimeout(stop, IDLE_MS);
    const now = Date.now();
    if (announcedAt !== null && now - announcedAt < TYPING_REPEAT_MS) return;
    if (!socket.connected) return;
    announcedAt = now;
    socket.emit('typing.start', target);
  };
  return { typed, stop };
}

/** Tells the others in the ticket that this person is typing. */
export function useTyping(ticketId: string, note: boolean) {
  const { socket } = useLive();
  const typing = useMemo(() => createTyping(socket, { ticketId, note }), [socket, ticketId, note]);
  useEffect(() => typing.stop, [typing]);
  return typing;
}
