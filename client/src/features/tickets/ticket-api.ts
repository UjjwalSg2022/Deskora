import type {
  ApiCursorPage,
  ApiPage,
  ApiSuccess,
  AssignTicketInput,
  BulkTicketResult,
  BulkTicketsInput,
  ChangeTicketStatusInput,
  CreateTicketInput,
  TicketActivity,
  TicketCounts,
  TicketDetail,
  TicketSummary,
  UpdateTicketInput,
} from '@deskora/shared';
import type { AppDispatch, RootState } from '../../app/store';
import { baseApi, unwrap } from '../../services/base-api';

/** The query parameters of GET /tickets, as text. */
export type TicketListParams = Record<string, string | number | undefined>;
/** Which ticket a change is for. The number finds the page, the ID is for the API. */
interface ForTicket<T> {
  id: string;
  number: number;
  input: T;
}

const one = (response: ApiSuccess<TicketDetail>) => unwrap(response);

export const ticketApi = baseApi.injectEndpoints({
  endpoints: (build) => {
    /** The three ways to change one ticket differ only in their path and body. */
    const change = <Input extends object>(path: string) =>
      build.mutation<TicketDetail, ForTicket<Input>>({
        query: ({ id, input }) => ({
          url: `/tickets/${id}${path}`,
          method: 'PATCH',
          body: input,
        }),
        transformResponse: one,
        onQueryStarted: async ({ number }, { dispatch, queryFulfilled }) => {
          try {
            // The answer is the new ticket, so the page can show it before it loads again.
            const { data } = await queryFulfilled;
            dispatch(ticketApi.util.updateQueryData('getTicket', number, () => data));
          } catch {
            // The page that asked shows the error. The tags below load the latest version.
          }
        },
        // Also after a failure: a conflict means that this page is out of date.
        invalidatesTags: ['Ticket', 'TicketList', 'Activity', 'Customer'],
      });

    return {
      listTickets: build.query<ApiPage<TicketSummary>, TicketListParams>({
        query: (params) => ({ url: '/tickets', params }),
        providesTags: ['TicketList'],
      }),
      getTicketCounts: build.query<TicketCounts, void>({
        query: () => '/tickets/counts',
        transformResponse: (response: ApiSuccess<TicketCounts>) => unwrap(response),
        providesTags: ['TicketList'],
      }),
      /** Addresses show the number of a ticket, but the API reads tickets by ID. */
      getTicket: build.query<TicketDetail, number>({
        queryFn: async (number, _api, _extra, request) => {
          const found = await request({ url: '/tickets', params: { q: `#${number}`, limit: 1 } });
          if (found.error) return { error: found.error };
          const id = (found.data as ApiPage<TicketSummary>).data[0]?.id;
          if (!id) {
            const message = 'This ticket does not exist, or you cannot see it.';
            return { error: { code: 'NOT_FOUND', message, details: [] } };
          }
          const ticket = await request(`/tickets/${id}`);
          if (ticket.error) return { error: ticket.error };
          return { data: unwrap(ticket.data as ApiSuccess<TicketDetail>) };
        },
        providesTags: (_ticket, _error, number) => [{ type: 'Ticket', id: number }],
      }),
      createTicket: build.mutation<TicketDetail, CreateTicketInput>({
        query: (body) => ({ url: '/tickets', method: 'POST', body }),
        transformResponse: one,
        invalidatesTags: ['TicketList', 'Customer'],
      }),
      updateTicket: change<UpdateTicketInput>(''),
      assignTicket: change<AssignTicketInput>('/assign'),
      changeTicketStatus: change<ChangeTicketStatusInput>('/status'),
      bulkTickets: build.mutation<BulkTicketResult[], BulkTicketsInput>({
        query: (body) => ({ url: '/tickets/bulk', method: 'POST', body }),
        transformResponse: (response: ApiSuccess<BulkTicketResult[]>) => unwrap(response),
        invalidatesTags: ['Ticket', 'TicketList', 'Activity', 'Customer'],
      }),
      deleteTicket: build.mutation<unknown, string>({
        query: (id) => ({ url: `/tickets/${id}`, method: 'DELETE' }),
        invalidatesTags: ['TicketList', 'Customer'],
      }),
      restoreTicket: build.mutation<TicketDetail, string>({
        query: (id) => ({ url: `/tickets/${id}/restore`, method: 'POST' }),
        transformResponse: one,
        invalidatesTags: ['Ticket', 'TicketList', 'Customer'],
      }),
      listActivity: build.infiniteQuery<ApiCursorPage<TicketActivity>, string, string | null>({
        infiniteQueryOptions: {
          initialPageParam: null,
          getNextPageParam: ({ meta }) => meta.nextCursor ?? undefined,
        },
        query: ({ queryArg: id, pageParam: cursor }) => ({
          url: `/tickets/${id}/activity`,
          params: { limit: 20, cursor: cursor ?? undefined },
        }),
        providesTags: (_pages, _error, id) => [{ type: 'Activity', id }],
      }),
    };
  },
});

/** Takes the unread mark away in every loaded list, without loading them again. */
export const markAsRead =
  (ticketId: string) =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    const lists = ticketApi.util.selectInvalidatedBy(getState(), ['TicketList']);
    for (const { endpointName, originalArgs } of lists) {
      if (endpointName !== 'listTickets') continue;
      const params = originalArgs as TicketListParams;
      dispatch(
        ticketApi.util.updateQueryData('listTickets', params, ({ data }) => {
          const ticket = data.find(({ id }) => id === ticketId);
          if (ticket) ticket.unreadCount = 0;
        }),
      );
    }
  };

/** The first reply stops a clock. That is no new version of the ticket, so it is loaded here. */
export const replyArrived =
  (ticketId: string) =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    const state = getState();
    for (const { endpointName, originalArgs } of ticketApi.util.selectInvalidatedBy(state, [
      'Ticket',
    ])) {
      if (endpointName !== 'getTicket') continue;
      const number = originalArgs as number;
      const { data } = ticketApi.endpoints.getTicket.select(number)(state);
      if (data?.id !== ticketId || !data.sla || data.sla.firstResponse.state === 'met') continue;
      dispatch(ticketApi.util.invalidateTags([{ type: 'Ticket', id: number }]));
    }
  };

export const {
  useListTicketsQuery,
  useGetTicketCountsQuery,
  useGetTicketQuery,
  useCreateTicketMutation,
  useUpdateTicketMutation,
  useAssignTicketMutation,
  useChangeTicketStatusMutation,
  useBulkTicketsMutation,
  useDeleteTicketMutation,
  useRestoreTicketMutation,
  useListActivityInfiniteQuery,
} = ticketApi;
