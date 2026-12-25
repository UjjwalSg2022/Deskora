import type { TicketDetail } from '@deskora/shared';
import { useEffect } from 'react';
import { Section } from '../../components/shared/Page';
import { ErrorState, Splash } from '../../components/shared/states';
import { Online } from '../../components/ui/Online';
import { useGetFileLinkMutation } from '../attachments/attachment-api';
import { useWorkspace } from '../workspace/workspace-context';
import { Composer } from './Composer';
import { useListMessagesInfiniteQuery, useMarkReadMutation } from './conversation-api';
import { MessageLog } from './MessageLog';
import { TypingLine } from './TypingLine';
import { useMarkAsRead } from './use-mark-as-read';
import { useOpenTicket } from './use-open-ticket';

/** What was said about a ticket, as it happens, and a place to answer. */
export function Conversation({ ticket }: { ticket: TicketDetail }) {
  const { workspace } = useWorkspace();
  const [getLink] = useGetFileLinkMutation();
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

  const [markRead] = useMarkReadMutation();
  const newest = messages?.at(-1);
  useMarkAsRead({
    newestId: messages && (newest?.id ?? 'none'),
    isMine: newest?.author.id === workspace.membershipId,
    canWrite: workspace.status === 'active',
    markRead: () => void markRead(ticket.id),
  });

  return (
    <Section
      title="Conversation"
      actions={customerOnline && <Online>{ticket.customer.name} is online</Online>}
    >
      {messages ? (
        <MessageLog
          messages={messages}
          sideOf={({ author }) =>
            author.id === workspace.membershipId
              ? 'mine'
              : author.kind === 'customer'
                ? 'customer'
                : 'team'
          }
          getLink={(id) => getLink(id).unwrap()}
          hasEarlier={hasNextPage}
          isLoadingEarlier={isFetchingNextPage}
          onEarlier={() => void fetchNextPage()}
        />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Splash />
      )}
      <TypingLine
        texts={writers.map(({ name, note }) => `${name} is ${note ? 'writing a note' : 'typing'}`)}
      />
      <Composer ticket={ticket} />
    </Section>
  );
}
