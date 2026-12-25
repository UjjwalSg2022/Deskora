import { TYPING_REPEAT_MS } from '@deskora/shared';
import { useEffect, useMemo } from 'react';

/** Without a key press for this long, someone has stopped typing. */
const IDLE_MS = 4_000;

/** Where to announce it. It must stay the same object while the ticket stays the same. */
export interface TypingChannel {
  isOpen: () => boolean;
  send: (event: 'typing.start' | 'typing.stop') => void;
}

function createTyping({ isOpen, send }: TypingChannel) {
  let announcedAt: number | null = null;
  let idle: number | undefined;
  const stop = () => {
    window.clearTimeout(idle);
    if (announcedAt === null) return;
    announcedAt = null;
    if (isOpen()) send('typing.stop');
  };
  const typed = () => {
    window.clearTimeout(idle);
    idle = window.setTimeout(stop, IDLE_MS);
    const now = Date.now();
    if (announcedAt !== null && now - announcedAt < TYPING_REPEAT_MS) return;
    if (!isOpen()) return;
    announcedAt = now;
    send('typing.start');
  };
  return { typed, stop };
}

/** Tells the others in the ticket that this person is typing. */
export function useTyping(channel: TypingChannel) {
  const typing = useMemo(() => createTyping(channel), [channel]);
  useEffect(() => typing.stop, [typing]);
  return typing;
}
