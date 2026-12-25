import { useEffect, useEffectEvent, useRef } from 'react';
import { usePageVisible } from '../../hooks/use-page-visible';

interface MarkAsReadOptions {
  /** `none` for a ticket without messages, and nothing while they are loading. */
  newestId: string | undefined;
  isMine: boolean;
  canWrite: boolean;
  markRead: () => void;
}

/**
 * A ticket counts as read while its newest message is on a page that someone looks at. Its
 * notifications are read with it, so opening a ticket counts even when nothing is new in it.
 */
export function useMarkAsRead({ newestId, isMine, canWrite, markRead }: MarkAsReadOptions): void {
  const isVisible = usePageVisible();
  const reported = useRef<string | null>(null);
  const report = useEffectEvent(markRead);

  useEffect(() => {
    if (!newestId || !isVisible || !canWrite || reported.current === newestId) return;
    // My own message is nothing new to me, but there may be others before it.
    const isFirst = reported.current === null;
    reported.current = newestId;
    if (isMine && !isFirst) return;
    report();
  }, [newestId, isMine, isVisible, canWrite]);
}
