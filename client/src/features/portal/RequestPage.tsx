import type { PortalTicket, TicketStatus } from '@deskora/shared';
import { ArrowLeft, SearchX } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { Section } from '../../components/shared/Page';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { useTitle } from '../../hooks/use-title';
import { hasCode } from '../../services/api-error';
import { formatDateTime } from '../../utils/format';
import { AttachmentList } from '../attachments/AttachmentList';
import { MessageLog } from '../conversations/MessageLog';
import { TypingLine } from '../conversations/TypingLine';
import { useMarkAsRead } from '../conversations/use-mark-as-read';
import { StatusBadge } from '../tickets/badges';
import { portalApi } from './portal-api';
import { usePortal } from './portal-context';
import { usePortalPolling } from './portal-live';
import { RatingSection } from './Rating';
import { ReplyForm } from './ReplyForm';
import { useOpenRequest } from './use-open-request';

/** The API answers 422 to anything else, which is no better than "not found". */
const isTicketId = (text: string) => /^[0-9a-f]{24}$/i.test(text);

export function RequestPage() {
  const { ticketId = '' } = useParams();
  const { to } = usePortal();
  const {
    currentData: ticket,
    error,
    refetch,
  } = portalApi.useGetTicketQuery(ticketId, {
    ...usePortalPolling(),
    skip: !isTicketId(ticketId),
  });
  if (!isTicketId(ticketId) || hasCode(error, 'NOT_FOUND')) {
    return (
      <EmptyState
        icon={SearchX}
        title="We cannot find this request"
        description="It does not exist, or it belongs to another account."
        action={<TextLink to={to('tickets')}>Back to my requests</TextLink>}
      />
    );
  }
  if (ticket) return <Request key={ticket.id} ticket={ticket} />;
  return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
}

/** The names of the statuses are the words of the team. This says what they mean here. */
const EXPLANATIONS: Record<TicketStatus, string> = {
  open: 'The team has your request.',
  in_progress: 'The team is working on it.',
  pending: 'The team is waiting for your answer.',
  resolved: 'The team thinks this is solved. If it is not, write below and it opens again.',
  closed: 'This request is finished. For a new problem, send a new request.',
};

function Request({ ticket }: { ticket: PortalTicket }) {
  const { number, subject, status, createdAt, agentName, category, attachments } = ticket;
  const { to } = usePortal();
  const [getLink] = portalApi.useGetFileLinkMutation();
  useTitle(`#${number} ${subject}`);
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-7 sm:px-6">
      <Link
        to={to('tickets')}
        className="text-ink-muted hover:text-ink inline-flex min-h-8 items-center gap-1.5 text-[15px]"
      >
        <ArrowLeft aria-hidden className="size-4" />
        My requests
      </Link>
      <header className="mt-2 mb-5">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight break-words">
          {subject}
        </h1>
        <p className="text-ink-muted mt-1.5 text-sm">
          #{number} · Sent {formatDateTime(createdAt)}
          {category && ` · ${category.name}`}
          {agentName && ` · ${agentName} takes care of it`}
        </p>
        <div role="status" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <StatusBadge status={status} />
          <span className="text-[15px]">{EXPLANATIONS[status]}</span>
        </div>
      </header>

      <RatingSection ticket={ticket} />
      <Section title="Your request">
        <p className="leading-7 break-words whitespace-pre-wrap">{ticket.description}</p>
        <AttachmentList files={attachments} getLink={(id) => getLink(id).unwrap()} />
      </Section>
      <Messages ticket={ticket} />
    </div>
  );
}

function Messages({ ticket: { id: ticketId, canReply } }: { ticket: PortalTicket }) {
  const [getLink] = portalApi.useGetFileLinkMutation();
  const [markRead] = portalApi.useMarkReadMutation();
  const { writers, latestMessageId } = useOpenRequest(ticketId, () => void markRead(ticketId));
  const { data, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } =
    portalApi.useListMessagesInfiniteQuery(ticketId, usePortalPolling());
  const messages = data?.pages.flatMap((page) => page.data).reverse();
  const newest = messages?.at(-1);

  // A message may have been saved after the list was loaded and before the ticket was opened.
  const isMissing =
    messages !== undefined &&
    latestMessageId !== null &&
    !messages.some(({ id }) => id === latestMessageId);
  useEffect(() => {
    if (isMissing) void refetch();
  }, [isMissing, latestMessageId, refetch]);

  useMarkAsRead({
    newestId: messages && (newest?.id ?? 'none'),
    isMine: newest?.author.kind === 'customer',
    canWrite: true,
    markRead: () => void markRead(ticketId),
  });

  return (
    <Section title="Conversation">
      {messages ? (
        messages.length === 0 ? (
          <p className="text-ink-muted">The team will answer here. You also get an email.</p>
        ) : (
          <MessageLog
            messages={messages}
            sideOf={({ author }) => (author.kind === 'customer' ? 'mine' : 'team')}
            getLink={(id) => getLink(id).unwrap()}
            hasEarlier={hasNextPage}
            isLoadingEarlier={isFetchingNextPage}
            onEarlier={() => void fetchNextPage()}
          />
        )
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Splash />
      )}
      <TypingLine texts={writers.map((name) => `${name} is typing`)} />
      {canReply && <ReplyForm ticketId={ticketId} />}
    </Section>
  );
}
