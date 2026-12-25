import type { ApiCursorPage, ApiSuccess, Message, PostMessageInput } from '@deskora/shared';
import type { AppDispatch, RootState } from '../../app/store';
import { baseApi, unwrap } from '../../services/base-api';
import { markAsRead, replyArrived } from '../tickets/ticket-api';

interface PostMessage {
  ticketId: string;
  input: PostMessageInput;
}

export const conversationApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Newest first. Each further page is older. */
    listMessages: build.infiniteQuery<ApiCursorPage<Message>, string, string | null>({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: ({ meta }) => meta.nextCursor ?? undefined,
      },
      query: ({ queryArg: ticketId, pageParam: cursor }) => ({
        url: `/tickets/${ticketId}/messages`,
        params: { limit: 30, cursor: cursor ?? undefined },
      }),
      providesTags: (_pages, _error, ticketId) => [{ type: 'Message', id: ticketId }],
    }),
    postMessage: build.mutation<Message, PostMessage>({
      query: ({ ticketId, input }) => ({
        url: `/tickets/${ticketId}/messages`,
        method: 'POST',
        body: input,
      }),
      transformResponse: (response: ApiSuccess<Message>) => unwrap(response),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled
          .then(({ data }) => (dispatch as AppDispatch)(messageArrived(data)))
          .catch(() => undefined);
      },
      // A failure can mean that someone closed the ticket meanwhile.
      invalidatesTags: (_message, error) => (error ? ['Ticket', 'TicketList'] : ['TicketList']),
    }),
    markRead: build.mutation<unknown, string>({
      query: (ticketId) => ({ url: `/tickets/${ticketId}/read`, method: 'POST' }),
      onQueryStarted: (ticketId, { dispatch, queryFulfilled }) => {
        queryFulfilled
          .then(() => (dispatch as AppDispatch)(markAsRead(ticketId)))
          .catch(() => undefined);
      },
    }),
  }),
});

/**
 * Shows a message that was just saved. The sender gets it twice, as the answer and as a live
 * update, and it appears once.
 */
export const messageArrived =
  (message: Message) =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    const { ticketId } = message;
    if (message.type === 'public' && message.author.kind === 'staff') {
      dispatch(replyArrived(ticketId));
    }
    dispatch(
      conversationApi.util.updateQueryData('listMessages', ticketId, ({ pages }) => {
        const newest = pages[0];
        if (!newest || pages.some(({ data }) => data.some(({ id }) => id === message.id))) return;
        const isOlder = ({ createdAt }: Message) => createdAt <= message.createdAt;
        const place = newest.data.findIndex(isOlder);
        newest.data.splice(place === -1 ? newest.data.length : place, 0, message);
      }),
    );
    // An answer that is on its way may have left the server before this message was saved.
    const list = conversationApi.endpoints.listMessages.select(ticketId)(getState());
    if (list.isLoading) {
      dispatch(conversationApi.util.invalidateTags([{ type: 'Message', id: ticketId }]));
    }
  };

export const { useListMessagesInfiniteQuery, usePostMessageMutation, useMarkReadMutation } =
  conversationApi;
