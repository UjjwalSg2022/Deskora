import type {
  ApiSuccess,
  Category,
  CreateCategoryInput,
  CreateTagInput,
  Tag,
  UpdateCategoryInput,
  UpdateTagInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const taxonomyApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Archived categories are included, because old tickets and history still name them. */
    listCategories: build.query<Category[], void>({
      query: () => ({ url: '/categories', params: { includeArchived: 'true' } }),
      transformResponse: (response: ApiSuccess<Category[]>) => unwrap(response),
      providesTags: ['Category'],
    }),
    createCategory: build.mutation<unknown, CreateCategoryInput>({
      query: (body) => ({ url: '/categories', method: 'POST', body }),
      invalidatesTags: ['Category'],
    }),
    updateCategory: build.mutation<unknown, UpdateCategoryInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/categories/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Category', 'Ticket', 'TicketList'],
    }),
    listTags: build.query<Tag[], void>({
      query: () => '/tags',
      transformResponse: (response: ApiSuccess<Tag[]>) => unwrap(response),
      providesTags: ['Tag'],
    }),
    createTag: build.mutation<unknown, CreateTagInput>({
      query: (body) => ({ url: '/tags', method: 'POST', body }),
      invalidatesTags: ['Tag'],
    }),
    updateTag: build.mutation<unknown, UpdateTagInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/tags/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Tag', 'Ticket', 'TicketList'],
    }),
    deleteTag: build.mutation<unknown, string>({
      query: (id) => ({ url: `/tags/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Tag', 'Ticket', 'TicketList'],
    }),
  }),
});

export const {
  useListCategoriesQuery,
  useCreateCategoryMutation,
  useUpdateCategoryMutation,
  useListTagsQuery,
  useCreateTagMutation,
  useUpdateTagMutation,
  useDeleteTagMutation,
} = taxonomyApi;
