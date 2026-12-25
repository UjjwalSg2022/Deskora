import type { Message, TicketDetail } from '@deskora/shared';
import { ArrowDown, Lock } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Online } from '../../components/ui/Online';
import { usePageVisible } from '../../hooks/use-page-visible';
import { formatDateTime } from '../../utils/format';
import { useWorkspace } from '../workspace/workspace-context';
import { Composer } from './Composer';
import { useListMessagesInfiniteQuery, useMarkReadMutation } from './conversation-api';
import { Markdown } from './Markdown';
import { useOpenTicket, type Writer } from './use-open-ticket';

/** What was said about a ticket, as it happens, and a place to answer. */
export function Conversation({ ticket }: { ticket: TicketDetail }) {
  const { customerOnline, writers, latestMessageId } = useOpenTicket(ticket);
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useListMessagesInfiniteQuery(ticket.id);
  const messages = data?.pages.flatMap((page) => page.data).reverse();

  // A message may have been saved after the list was loaded and before the ticket was opened.
  const isLoaded = messages !== undefined;
  const isMissing =
    isLoaded && latestMessageId !== null && !messages.some(({ id }) => id === latestMessageId);
  useEffect(() => {
    if (isMissing) void refetch();
  }, [isMissing, latestMessageId, refetch]);

  useMarkAsRead(ticket.id, messages && (messages.at(-1) ?? 'none'));

  return (
    <Section
      title="Conversation"
      actions={customerOnline && <Online>{ticket.customer.name} is online</Online>}
    >
      {messages ? (
        <MessageLog
          messages={messages}
          hasEarlier={hasNextPage}
          isLoadingEarlier={isFetchingNextPage}
          onEarlier={() => void fetchNextPage()}
        />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Splash />
      )}
      <TypingLine writers={writers} />
      <Composer ticket={ticket} />
    </Section>
  );
}

/**
 * A ticket counts as read while its newest message is on a page that someone looks at. Its
 * notifications are read with it, so opening a ticket counts even when nothing is new in it.
 */
function useMarkAsRead(ticketId: string, newest: Message | 'none' | undefined): void {
  const { workspace } = useWorkspace();
  const [markRead] = useMarkReadMutation();
  const isVisible = usePageVisible();
  const reported = useRef<string | null>(null);
  const canWrite = workspace.status === 'active';
  const newestId = newest === 'none' ? newest : newest?.id;
  const isMine = newest !== 'none' && newest?.author.id === workspace.membershipId;

  useEffect(() => {
    if (!newestId || !isVisible || !canWrite || reported.current === newestId) return;
    // My own message is nothing new to me, but there may be others before it.
    const isFirst = reported.current === null;
    reported.current = newestId;
    if (isMine && !isFirst) return;
    void markRead(ticketId);
  }, [newestId, isMine, isVisible, canWrite, ticketId, markRead]);
}

/** So close to the end that the person is reading the newest message. */
const NEAR_END_PX = 80;

interface MessageLogProps {
  /** Oldest first. */
  messages: Message[];
  hasEarlier: boolean;
  isLoadingEarlier: boolean;
  onEarlier: () => void;
}

function MessageLog({ messages, hasEarlier, isLoadingEarlier, onEarlier }: MessageLogProps) {
  const { workspace } = useWorkspace();
  const box = useRef<HTMLDivElement>(null);
  /** How far the end was from the bottom, before new messages changed the height. */
  const fromEnd = useRef(0);
  const [isAway, setAway] = useState(false);
  const [seenId, setSeenId] = useState(messages.at(-1)?.id);
  const firstId = messages[0]?.id;
  const last = messages.at(-1);
  const lastId = last?.id;
  const lastIsMine = last?.author.id === workspace.membershipId;
  const previous = useRef({ firstId, lastId });

  // Follows new messages, except when someone has scrolled up to read. Earlier messages are
  // added above without moving what is on the screen.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const hasNews = previous.current.lastId !== lastId;
    const hasOlder = previous.current.firstId !== firstId && !hasNews;
    previous.current = { firstId, lastId };
    if (hasOlder) element.scrollTop = element.scrollHeight - fromEnd.current - element.clientHeight;
    else if (fromEnd.current < NEAR_END_PX || (hasNews && lastIsMine)) {
      element.scrollTop = element.scrollHeight;
    }
  }, [firstId, lastId, lastIsMine]);

  const onScroll = () => {
    const element = box.current;
    if (!element) return;
    fromEnd.current = element.scrollHeight - element.scrollTop - element.clientHeight;
    const away = fromEnd.current >= NEAR_END_PX;
    setAway(away);
    if (!away) setSeenId(lastId);
  };
  if (messages.length === 0) {
    return <p className="text-ink-muted pb-4">Nobody has written yet.</p>;
  }
  return (
    <div className="relative">
      <div
        ref={box}
        role="log"
        aria-label="Messages"
        aria-busy={isLoadingEarlier}
        // Someone with a keyboard needs the focus here to scroll.
        tabIndex={0}
        onScroll={onScroll}
        className="-mx-1 max-h-[65dvh] overflow-y-auto px-1 [overflow-anchor:none]"
      >
        {hasEarlier && (
          <div className="pb-4 text-center">
            <Button variant="secondary" size="sm" busy={isLoadingEarlier} onClick={onEarlier}>
              Show earlier messages
            </Button>
          </div>
        )}
        <ol className="space-y-3">
          {messages.map((message) => (
            <MessageItem
              key={message.id}
              message={message}
              isMine={message.author.id === workspace.membershipId}
            />
          ))}
        </ol>
      </div>
      {isAway && seenId !== lastId && (
        <Button
          size="sm"
          className="shadow-overlay absolute bottom-2 left-1/2 -translate-x-1/2"
          onClick={() => box.current?.scrollTo({ top: box.current.scrollHeight })}
        >
          <ArrowDown aria-hidden className="size-3.5" />
          New message
        </Button>
      )}
    </div>
  );
}

function MessageItem({ message, isMine }: { message: Message; isMine: boolean }) {
  const { type, author, body, createdAt } = message;
  const isNote = type === 'internal_note';
  const look = isNote
    ? 'border-warning/40 bg-warning-soft'
    : author.kind === 'customer'
      ? 'border-line bg-canvas'
      : 'border-line bg-surface';
  return (
    <li className={`rounded-card border px-4 py-3 ${look}`}>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <Avatar name={author.name} />
        <span className="font-medium">{author.name}</span>
        <span className="text-ink-muted text-xs">
          {isMine ? 'You' : author.kind === 'customer' ? 'Customer' : 'Team'}
        </span>
        {isNote && (
          <span className="text-warning inline-flex items-center gap-1 text-xs font-medium">
            <Lock aria-hidden className="size-3" />
            Internal note
          </span>
        )}
        <time dateTime={createdAt} className="text-ink-muted ml-auto text-xs">
          {formatDateTime(createdAt)}
        </time>
      </div>
      <Markdown>{body}</Markdown>
    </li>
  );
}

/** Keeps its height when nobody types, so the page does not jump. */
function TypingLine({ writers }: { writers: Writer[] }) {
  const text =
    writers.length > 2
      ? 'Several people are typing'
      : writers
          .map(({ name, note }) => `${name} is ${note ? 'writing a note' : 'typing'}`)
          .join(', ');
  return <p className="text-ink-muted h-7 truncate pt-1.5 text-xs">{text && `${text}…`}</p>;
}
