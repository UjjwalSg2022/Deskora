import { API_PREFIX } from '@deskora/shared';
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

const apiOrigin = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin;

/** Each feature adds its own endpoints with baseApi.injectEndpoints(). */
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({ baseUrl: `${apiOrigin}${API_PREFIX}`, credentials: 'include' }),
  endpoints: () => ({}),
});
