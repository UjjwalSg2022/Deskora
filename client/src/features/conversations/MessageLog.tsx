import type { Attachment, AuthorKind, MessageType } from '@deskora/shared';
import { ArrowDown, Lock } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { formatDateTime } from '../../utils/format';
import { AttachmentList, type GetLink } from '../attachments/AttachmentList';
import { Markdown } from './Markdown';

/** So close to the end that the person is reading the newest message. */
const NEAR_END_PX = 80;

/** A message as staff or a customer gets it. Only staff messages have a type. */
export interface LogMessage {
  id: string;
  type?: MessageType;
  author: { kind: AuthorKind; name: string };
  body: string;
  attachments: Attachment[];
  createdAt: string;
}
type Side = 'mine' | 'customer' | 'team';

interface MessageLogProps<M extends LogMessage> {
  /** Oldest first. */
  messages: M[];
  /** Who wrote it, as the reader sees it. */
  sideOf: (message: M) => Side;
  getLink: GetLink;
  hasEarlier: boolean;
  isLoadingEarlier: boolean;
  onEarlier: () => void;
}

/** Follows the newest message, but never moves away from what someone is reading. */
export function MessageLog<M extends LogMessage>({
  messages,
  sideOf,
  getLink,
  hasEarlier,
  isLoadingEarlier,
  onEarlier,
}: MessageLogProps<M>) {
  const box = useRef<HTMLDivElement>(null);
  /** How far the end was from the bottom, before new messages changed the height. */
  const fromEnd = useRef(0);
  const [isAway, setAway] = useState(false);
  const [seenId, setSeenId] = useState(messages.at(-1)?.id);
  const firstId = messages[0]?.id;
  const last = messages.at(-1);
  const lastId = last?.id;
  const lastIsMine = last !== undefined && sideOf(last) === 'mine';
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
              side={sideOf(message)}
              getLink={getLink}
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

const SIDE_LABELS: Record<Side, string> = { mine: 'You', customer: 'Customer', team: 'Team' };

interface MessageItemProps {
  message: LogMessage;
  side: Side;
  getLink: GetLink;
}

function MessageItem({ message, side, getLink }: MessageItemProps) {
  const { type, author, body, attachments, createdAt } = message;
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
        <span className="text-ink-muted text-xs">{SIDE_LABELS[side]}</span>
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
      <AttachmentList files={attachments} getLink={getLink} />
    </li>
  );
}
