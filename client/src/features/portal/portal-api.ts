import type {
  ApiCursorPage,
  ApiPage,
  ApiSuccess,
  Attachment,
  CategoryRef,
  ChangePasswordInput,
  CreatePortalTicketInput,
  DownloadLink,
  EmailOnlyInput,
  LoginInput,
  PortalMessage,
  PortalNotification,
  PortalProfile,
  PortalRefreshResult,
  PortalRegisterInput,
  PortalSignInResult,
  PortalTicket,
  PortalTicketSummary,
  PostPortalMessageInput,
  RateTicketInput,
  ResetPasswordInput,
  TicketRating,
  TicketStatus,
  UpdatePortalProfileInput,
} from '@deskora/shared';
import { createApi } from '@reduxjs/toolkit/query/react';
import { createAuthorizedQuery } from '../../services/authorized-query';
import { unwrap } from '../../services/base-api';
import { fileForm } from '../attachments/file-form';
import { addToPages } from '../conversations/message-pages';
import { customerSignedIn, customerSignedOut, portalSessionOf } from './portal-session';
import type { PortalDispatch } from './portal-store';

const { baseQuery, refreshSession } = createAuthorizedQuery<PortalRefreshResult>({
  sessionOf: (api) => {
    const { status, accessToken, customerId } = portalSessionOf(api);
    return { isSignedIn: status === 'signedIn', accessToken, identity: String(customerId) };
  },
  prefixOf: (api) => `/portal/${portalSessionOf(api).slug}`,
  lockOf: (api) => `deskora-refresh-${portalSessionOf(api).slug}`,
  onRefreshed: (api, result) => void api.dispatch(customerSignedIn(result)),
  onEnded: (api) =>
    void api.dispatch(
      customerSignedOut(portalSessionOf(api).status === 'signedIn' ? 'expired' : 'never'),
    ),
});

export interface TicketFilter {
  status?: TicketStatus[];
  page: number;
}

/** What one customer sees and does. All of it is dropped when they log out. */
export const portalApi = createApi({
  reducerPath: 'portalApi',
  baseQuery,
  tagTypes: ['Me', 'Ticket', 'TicketList', 'Message', 'Notification'],
  refetchOnMountOrArgChange: 5,
  refetchOnReconnect: true,
  endpoints: (build) => ({
    startSession: build.mutation<null, void>({
      queryFn: async (_arg, api) => {
        const error = await refreshSession(api);
        return error ? { error } : { data: null };
      },
    }),
    register: build.mutation<unknown, PortalRegisterInput>({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
    }),
    activate: build.mutation<PortalSignInResult, ResetPasswordInput>({
      query: (body) => ({ url: '/auth/activate', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<PortalSignInResult>) => unwrap(response),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(({ data }) => dispatch(customerSignedIn(data))).catch(() => undefined);
      },
    }),
    login: build.mutation<PortalSignInResult, LoginInput>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<PortalSignInResult>) => unwrap(response),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(({ data }) => dispatch(customerSignedIn(data))).catch(() => undefined);
      },
    }),
    logout: build.mutation<unknown, void>({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(() => dispatch(customerSignedOut('logout'))).catch(() => undefined);
      },
    }),
    forgotPassword: build.mutation<unknown, EmailOnlyInput>({
      query: (body) => ({ url: '/auth/forgot-password', method: 'POST', body }),
    }),
    resetPassword: build.mutation<unknown, ResetPasswordInput>({
      query: (body) => ({ url: '/auth/reset-password', method: 'POST', body }),
    }),

    getProfile: build.query<PortalProfile, void>({
      query: () => '/me',
      transformResponse: (response: ApiSuccess<PortalProfile>) => unwrap(response),
      providesTags: ['Me'],
    }),
    updateProfile: build.mutation<unknown, UpdatePortalProfileInput>({
      query: (body) => ({ url: '/me', method: 'PATCH', body }),
      invalidatesTags: ['Me'],
    }),
    changePassword: build.mutation<unknown, ChangePasswordInput>({
      query: (body) => ({ url: '/me/change-password', method: 'POST', body }),
    }),

    listCategories: build.query<CategoryRef[], void>({
      query: () => '/categories',
      transformResponse: (response: ApiSuccess<CategoryRef[]>) => unwrap(response),
    }),
    listTickets: build.query<ApiPage<PortalTicketSummary>, TicketFilter>({
      query: ({ status, page }) => ({
        url: '/tickets',
        params: { status: status?.join(','), page, limit: 20 },
      }),
      providesTags: ['TicketList'],
    }),
    getTicket: build.query<PortalTicket, string>({
      query: (id) => `/tickets/${id}`,
      transformResponse: (response: ApiSuccess<PortalTicket>) => unwrap(response),
      providesTags: (_ticket, _error, id) => [{ type: 'Ticket', id }],
    }),
    createTicket: build.mutation<PortalTicket, CreatePortalTicketInput>({
      query: (body) => ({ url: '/tickets', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<PortalTicket>) => unwrap(response),
      invalidatesTags: ['TicketList'],
    }),
    rateTicket: build.mutation<TicketRating, { ticketId: string; input: RateTicketInput }>({
      query: ({ ticketId, input }) => ({
        url: `/tickets/${ticketId}/rating`,
        method: 'POST',
        body: input,
      }),
      transformResponse: (response: ApiSuccess<TicketRating>) => unwrap(response),
      invalidatesTags: (_rating, _error, { ticketId }) => [{ type: 'Ticket', id: ticketId }],
    }),

    /** Newest first. Each further page is older. */
    listMessages: build.infiniteQuery<ApiCursorPage<PortalMessage>, string, string | null>({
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
    postMessage: build.mutation<PortalMessage, { ticketId: string; input: PostPortalMessageInput }>(
      {
        query: ({ ticketId, input }) => ({
          url: `/tickets/${ticketId}/messages`,
          method: 'POST',
          body: input,
        }),
        transformResponse: (response: ApiSuccess<PortalMessage>) => unwrap(response),
        onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
          queryFulfilled
            .then(({ data }) => (dispatch as PortalDispatch)(portalMessageArrived(data)))
            .catch(() => undefined);
        },
        // An answer can open the ticket again, and a failure can mean that it was closed.
        invalidatesTags: (_message, _error, { ticketId }) => [
          { type: 'Ticket', id: ticketId },
          'TicketList',
        ],
      },
    ),
    markRead: build.mutation<unknown, string>({
      query: (ticketId) => ({ url: `/tickets/${ticketId}/read`, method: 'POST' }),
      invalidatesTags: ['TicketList', 'Notification'],
    }),

    uploadFile: build.mutation<Attachment, File>({
      query: (file) => ({ url: '/attachments', method: 'POST', body: fileForm(file) }),
      transformResponse: (response: ApiSuccess<Attachment>) => unwrap(response),
    }),
    discardFile: build.mutation<unknown, string>({
      query: (id) => ({ url: `/attachments/${id}`, method: 'DELETE' }),
    }),
    getFileLink: build.mutation<DownloadLink, string>({
      query: (id) => `/attachments/${id}/download`,
      transformResponse: (response: ApiSuccess<DownloadLink>) => unwrap(response),
    }),

    listNotifications: build.infiniteQuery<ApiCursorPage<PortalNotification>, void, string | null>({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: ({ meta }) => meta.nextCursor ?? undefined,
      },
      query: ({ pageParam: cursor }) => ({
        url: '/notifications',
        params: { limit: 20, cursor: cursor ?? undefined },
      }),
      providesTags: ['Notification'],
    }),
    countUnread: build.query<number, void>({
      query: () => '/notifications/unread-count',
      transformResponse: (response: ApiSuccess<{ count: number }>) => unwrap(response).count,
      providesTags: ['Notification'],
    }),
    readNotification: build.mutation<unknown, string>({
      query: (id) => ({ url: `/notifications/${id}/read`, method: 'PATCH' }),
      invalidatesTags: ['Notification'],
    }),
    readAllNotifications: build.mutation<unknown, void>({
      query: () => ({ url: '/notifications/read-all', method: 'POST' }),
      invalidatesTags: ['Notification'],
    }),
  }),
});

/** Shows a message that was just saved, whoever wrote it. */
export const portalMessageArrived =
  (message: PortalMessage) =>
  (dispatch: PortalDispatch, getState: () => unknown): void => {
    const { ticketId } = message;
    dispatch(
      portalApi.util.updateQueryData('listMessages', ticketId, ({ pages }) => {
        addToPages(pages, message);
      }),
    );
    // An answer that is on its way may have left the server before this message was saved.
    const list = portalApi.endpoints.listMessages.select(ticketId)(getState() as never);
    if (list.isLoading) {
      dispatch(portalApi.util.invalidateTags([{ type: 'Message', id: ticketId }]));
    }
  };

/** Everyone who asks to start the session shares the answer. */
export const useStartPortalSession = () =>
  portalApi.useStartSessionMutation({ fixedCacheKey: 'start' });
