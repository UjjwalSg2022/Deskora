import {
  API_PREFIX,
  type ApiPage,
  type ApiSuccess,
  type ArticleFeedbackInput,
  type HelpArticle,
  type HelpArticleSummary,
  type HelpCategory,
  type PortalInfo,
} from '@deskora/shared';
import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
} from '@reduxjs/toolkit/query/react';
import { toApiError, type ApiError } from '../../services/api-error';
import { apiOrigin } from '../../services/authorized-query';
import { unwrap } from '../../services/base-api';
import { portalSessionOf } from './portal-session';

const fetchIt = fetchBaseQuery({ baseUrl: `${apiOrigin}${API_PREFIX}/portal` });

const openQuery: BaseQueryFn<string | FetchArgs, unknown, ApiError> = async (args, api, extra) => {
  const request = typeof args === 'string' ? { url: args } : args;
  const url = `/${portalSessionOf(api).slug}${request.url}`;
  const { data, error } = await fetchIt({ ...request, url }, api, extra);
  return error ? { error: toApiError(error) } : { data };
};

export interface ArticleSearch {
  q?: string;
  category?: string;
  page?: number;
}

/** What anybody can read without an account. */
export const helpApi = createApi({
  reducerPath: 'helpApi',
  baseQuery: openQuery,
  tagTypes: ['Info'],
  refetchOnReconnect: true,
  endpoints: (build) => ({
    getPortal: build.query<PortalInfo, void>({
      query: () => '',
      transformResponse: (response: ApiSuccess<PortalInfo>) => unwrap(response),
      providesTags: ['Info'],
    }),
    listHelpCategories: build.query<HelpCategory[], void>({
      query: () => '/article-categories',
      transformResponse: (response: ApiSuccess<HelpCategory[]>) => unwrap(response),
    }),
    listHelpArticles: build.query<ApiPage<HelpArticleSummary>, ArticleSearch>({
      query: (params) => ({ url: '/articles', params }),
    }),
    getHelpArticle: build.query<HelpArticle, string>({
      query: (slug) => `/articles/${encodeURIComponent(slug)}`,
      transformResponse: (response: ApiSuccess<HelpArticle>) => unwrap(response),
    }),
    sendFeedback: build.mutation<unknown, { slug: string; input: ArticleFeedbackInput }>({
      query: ({ slug, input }) => ({
        url: `/articles/${encodeURIComponent(slug)}/feedback`,
        method: 'POST',
        body: input,
      }),
    }),
  }),
});

export const {
  useGetPortalQuery,
  useListHelpCategoriesQuery,
  useListHelpArticlesQuery,
  useGetHelpArticleQuery,
  useSendFeedbackMutation,
} = helpApi;
