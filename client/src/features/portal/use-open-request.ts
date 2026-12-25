import { TYPING_EXPIRY_MS, type PortalServerEvents } from '@deskora/shared';
import { useEffect, useEffectEvent, useState } from 'react';
import { usePortalLive } from './portal-live';

type TypingEvent = Parameters<PortalServerEvents['typing.changed']>[0];
type NewsEvent = Parameters<PortalServerEvents['notification.created']>[0];
type MessageEvent = Parameters<PortalServerEvents['message.created']>[0];

/**
 * Follows one ticket: who on the team is typing, and which message is the newest. `onSeen`
 * runs when a notification arrives about what the customer is looking at.
 */
export function useOpenRequest(ticketId: string, onSeen: () => void) {
  const reportSeen = useEffectEvent(onSeen);
  const { socket } = usePortalLive();
  const [writers, setWriters] = useState<string[]>([]);
  /** What the server had when this ticket was opened. */
  const [latestMessageId, setLatestMessageId] = useState<string | null>(null);

  useEffect(() => {
    if (!socket) return;
    let left = false;
    const timers = new Map<string, number>();
    const stopped = (name: string) => {
      window.clearTimeout(timers.get(name));
      timers.delete(name);
      setWriters((before) => before.filter((writer) => writer !== name));
    };
    const open = () =>
      socket.emit('ticket.open', { ticketId }, (answer) => {
        if (!left && answer.ok) setLatestMessageId(answer.latestMessageId);
      });
    const onDisconnect = () => {
      for (const name of [...timers.keys()]) stopped(name);
    };
    const onTyping = (event: TypingEvent) => {
      if (event.ticketId !== ticketId) return;
      stopped(event.name);
      if (!event.typing) return;
      setWriters((before) => [...before, event.name]);
      // The word that they stopped can get lost.
      timers.set(
        event.name,
        window.setTimeout(() => stopped(event.name), TYPING_EXPIRY_MS),
      );
    };
    const onMessage = (message: MessageEvent) => {
      if (message.ticketId === ticketId) stopped(message.author.name);
    };

    const onNews = ({ ticket }: NewsEvent) => {
      if (ticket.id === ticketId && document.visibilityState === 'visible') reportSeen();
    };

    socket.on('connect', open);
    socket.on('disconnect', onDisconnect);
    socket.on('typing.changed', onTyping);
    socket.on('message.created', onMessage);
    socket.on('notification.created', onNews);
    if (socket.connected) open();
    return () => {
      left = true;
      socket.off('connect', open);
      socket.off('disconnect', onDisconnect);
      socket.off('typing.changed', onTyping);
      socket.off('message.created', onMessage);
      socket.off('notification.created', onNews);
      if (socket.connected) socket.emit('ticket.leave', { ticketId });
      for (const timer of timers.values()) window.clearTimeout(timer);
    };
  }, [socket, ticketId]);

  return { writers, latestMessageId };
}
