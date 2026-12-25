import type {
  ApiCursorPage,
  ApiSuccess,
  Notification,
  NotificationPreferences,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const notificationApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Newest first. */
    listNotifications: build.infiniteQuery<
      ApiCursorPage<Notification>,
      { unread: boolean },
      string | null
    >({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: ({ meta }) => meta.nextCursor ?? undefined,
      },
      query: ({ queryArg: { unread }, pageParam: cursor }) => ({
        url: '/notifications',
        params: { limit: 30, unread: unread ? 'true' : undefined, cursor: cursor ?? undefined },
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
    getPreferences: build.query<NotificationPreferences, void>({
      query: () => '/notification-preferences',
      transformResponse: (response: ApiSuccess<NotificationPreferences>) => unwrap(response),
      providesTags: ['NotificationPreferences'],
    }),
    savePreferences: build.mutation<unknown, NotificationPreferences>({
      query: (body) => ({ url: '/notification-preferences', method: 'PUT', body }),
      invalidatesTags: ['NotificationPreferences'],
    }),
  }),
});

export const {
  useListNotificationsInfiniteQuery,
  useCountUnreadQuery,
  useReadNotificationMutation,
  useReadAllNotificationsMutation,
  useGetPreferencesQuery,
  useSavePreferencesMutation,
} = notificationApi;
