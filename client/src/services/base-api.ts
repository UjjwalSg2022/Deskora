import type { ApiSuccess } from '@deskora/shared';
import { createApi } from '@reduxjs/toolkit/query/react';
import { baseQuery } from './base-query';

/** Each feature adds its own endpoints with baseApi.injectEndpoints(). */
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery,
  tagTypes: [
    'Me',
    'Session',
    'Workspace',
    'Member',
    'Invitation',
    'Team',
    'Category',
    'Tag',
    'Customer',
    'Ticket',
    'TicketList',
    'Activity',
    'Message',
    'SlaPolicy',
    'Notification',
    'NotificationPreferences',
    'Article',
    'ArticleCategory',
  ],
  // Going back to a page shows the saved data at once and checks for newer data.
  refetchOnMountOrArgChange: 5,
  refetchOnReconnect: true,
  endpoints: () => ({}),
});

export const unwrap = <T>(response: ApiSuccess<T>): T => response.data;
