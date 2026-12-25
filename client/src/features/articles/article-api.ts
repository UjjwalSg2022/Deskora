import type {
  ApiCursorPage,
  ApiPage,
  ApiSuccess,
  Article,
  ArticleCategory,
  ArticleComment,
  ArticleSummary,
  CreateArticleCategoryInput,
  CreateArticleInput,
  ListArticlesQuery,
  UpdateArticleCategoryInput,
  UpdateArticleInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const one = (response: ApiSuccess<Article>) => unwrap(response);

const articleApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listArticles: build.query<ApiPage<ArticleSummary>, Partial<ListArticlesQuery>>({
      query: (params) => ({ url: '/articles', params }),
      providesTags: [{ type: 'Article', id: 'LIST' }],
    }),
    getArticle: build.query<Article, string>({
      query: (id) => `/articles/${id}`,
      transformResponse: one,
      providesTags: ['Article'],
    }),
    /** Newest first. */
    listArticleComments: build.infiniteQuery<ApiCursorPage<ArticleComment>, string, string | null>({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: ({ meta }) => meta.nextCursor ?? undefined,
      },
      query: ({ queryArg: id, pageParam: cursor }) => ({
        url: `/articles/${id}/comments`,
        params: { cursor: cursor ?? undefined },
      }),
    }),
    createArticle: build.mutation<Article, CreateArticleInput>({
      query: (body) => ({ url: '/articles', method: 'POST', body }),
      transformResponse: one,
      invalidatesTags: ['Article'],
    }),
    updateArticle: build.mutation<Article, { id: string; input: UpdateArticleInput }>({
      query: ({ id, input }) => ({ url: `/articles/${id}`, method: 'PATCH', body: input }),
      transformResponse: one,
      invalidatesTags: ['Article'],
    }),
    setPublished: build.mutation<Article, { id: string; published: boolean }>({
      query: ({ id, published }) => ({
        url: `/articles/${id}/${published ? 'publish' : 'unpublish'}`,
        method: 'POST',
      }),
      transformResponse: one,
      invalidatesTags: ['Article'],
    }),
    deleteArticle: build.mutation<unknown, string>({
      query: (id) => ({ url: `/articles/${id}`, method: 'DELETE' }),
      // The list, but not the article: its page is still open and would ask for it again.
      invalidatesTags: [{ type: 'Article', id: 'LIST' }],
    }),
    listArticleCategories: build.query<ArticleCategory[], void>({
      query: () => '/article-categories',
      transformResponse: (response: ApiSuccess<ArticleCategory[]>) => unwrap(response),
      providesTags: ['ArticleCategory'],
    }),
    createArticleCategory: build.mutation<unknown, CreateArticleCategoryInput>({
      query: (body) => ({ url: '/article-categories', method: 'POST', body }),
      invalidatesTags: ['ArticleCategory'],
    }),
    updateArticleCategory: build.mutation<unknown, UpdateArticleCategoryInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/article-categories/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['ArticleCategory', 'Article'],
    }),
    deleteArticleCategory: build.mutation<unknown, string>({
      query: (id) => ({ url: `/article-categories/${id}`, method: 'DELETE' }),
      invalidatesTags: ['ArticleCategory'],
    }),
  }),
});

export const {
  useListArticlesQuery,
  useGetArticleQuery,
  useListArticleCommentsInfiniteQuery,
  useCreateArticleMutation,
  useUpdateArticleMutation,
  useSetPublishedMutation,
  useDeleteArticleMutation,
  useListArticleCategoriesQuery,
  useCreateArticleCategoryMutation,
  useUpdateArticleCategoryMutation,
  useDeleteArticleCategoryMutation,
} = articleApi;
