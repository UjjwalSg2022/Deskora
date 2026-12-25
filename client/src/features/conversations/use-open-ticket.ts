import { TYPING_EXPIRY_MS, type StaffServerEvents, type TicketDetail } from '@deskora/shared';
import { useEffect, useState } from 'react';
import { useAppStore } from '../../hooks/store';
import { baseApi } from '../../services/base-api';
import { useLive } from '../live/live-context';
import { ticketApi } from '../tickets/ticket-api';

type TypingEvent = Parameters<StaffServerEvents['typing.changed']>[0];
type PresenceEvent = Parameters<StaffServerEvents['presence.changed']>[0];
type MessageEvent = Parameters<StaffServerEvents['message.created']>[0];

export interface Writer {
  key: string;
  name: string;
  note: boolean;
}

const keyOf = ({ kind, id }: { kind: string; id: string }) => `${kind}:${id}`;

/** Follows one ticket: its messages, who is typing, and whether the customer is there. */
export function useOpenTicket({ id, number }: Pick<TicketDetail, 'id' | 'number'>) {
  const { socket } = useLive();
  const store = useAppStore();
  const [customerOnline, setCustomerOnline] = useState(false);
  const [writers, setWriters] = useState<Writer[]>([]);
  /** What the server had when this ticket was opened. */
  const [latestMessageId, setLatestMessageId] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    const timers = new Map<string, number>();
    const stopped = (key: string) => {
      window.clearTimeout(timers.get(key));
      timers.delete(key);
      setWriters((before) => before.filter((writer) => writer.key !== key));
    };

    const open = () =>
      socket.emit('ticket.open', { ticketId: id }, (answer) => {
        if (left) return;
        const { data } = ticketApi.endpoints.getTicket.select(number)(store.getState());
        if (!answer.ok || (data && data.version < answer.version)) {
          store.dispatch(baseApi.util.invalidateTags([{ type: 'Ticket', id: number }]));
        }
        if (!answer.ok) return;
        setCustomerOnline(answer.customerPresence === 'online');
        setLatestMessageId(answer.latestMessageId);
      });
    const onDisconnect = () => {
      setCustomerOnline(false);
      for (const key of [...timers.keys()]) stopped(key);
    };
    const onPresence = ({ person, ticketId, presence }: PresenceEvent) => {
      if (person.kind === 'customer' && ticketId === id) setCustomerOnline(presence === 'online');
    };
    const onTyping = ({ ticketId, person, note, typing }: TypingEvent) => {
      if (ticketId !== id) return;
      const key = keyOf(person);
      stopped(key);
      if (!typing) return;
      setWriters((before) => [...before, { key, name: person.name, note }]);
      // The word that they stopped can get lost.
      timers.set(
        key,
        window.setTimeout(() => stopped(key), TYPING_EXPIRY_MS),
      );
    };
    const onMessage = ({ ticketId, author }: MessageEvent) => {
      if (ticketId === id) stopped(keyOf(author));
    };

    socket.on('connect', open);
    socket.on('disconnect', onDisconnect);
    socket.on('presence.changed', onPresence);
    socket.on('typing.changed', onTyping);
    socket.on('message.created', onMessage);
    if (socket.connected) open();
    return () => {
      left = true;
      socket.off('connect', open);
      socket.off('disconnect', onDisconnect);
      socket.off('presence.changed', onPresence);
      socket.off('typing.changed', onTyping);
      socket.off('message.created', onMessage);
      if (socket.connected) socket.emit('ticket.leave', { ticketId: id });
      for (const timer of timers.values()) window.clearTimeout(timer);
    };
  }, [socket, store, id, number]);

  return { customerOnline, writers, latestMessageId };
}
