import type {
  ApiSuccess,
  CreateWorkspaceInput,
  DeleteWorkspaceInput,
  SetBusinessHoursInput,
  TransferOwnershipInput,
  UpdateWorkspaceInput,
  Workspace,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

type ForWorkspace<T> = T & { workspaceId: string };

const workspaceApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getWorkspace: build.query<Workspace, string>({
      query: (id) => `/workspaces/${id}`,
      transformResponse: (response: ApiSuccess<Workspace>) => unwrap(response),
      providesTags: ['Workspace'],
    }),
    createWorkspace: build.mutation<Workspace, CreateWorkspaceInput>({
      query: (body) => ({ url: '/workspaces', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<Workspace>) => unwrap(response),
      invalidatesTags: ['Me'],
    }),
    checkSlug: build.query<{ available: boolean }, string>({
      query: (slug) => ({ url: '/workspaces/slug-availability', params: { slug } }),
      transformResponse: (response: ApiSuccess<{ available: boolean }>) => unwrap(response),
    }),
    updateWorkspace: build.mutation<Workspace, ForWorkspace<UpdateWorkspaceInput>>({
      query: ({ workspaceId, ...body }) => ({
        url: `/workspaces/${workspaceId}`,
        method: 'PATCH',
        body,
      }),
      transformResponse: (response: ApiSuccess<Workspace>) => unwrap(response),
      invalidatesTags: ['Workspace', 'Me'],
    }),
    setBusinessHours: build.mutation<unknown, ForWorkspace<SetBusinessHoursInput>>({
      query: ({ workspaceId, ...body }) => ({
        url: `/workspaces/${workspaceId}/business-hours`,
        method: 'PUT',
        body,
      }),
      invalidatesTags: ['Workspace'],
    }),
    transferOwnership: build.mutation<unknown, ForWorkspace<TransferOwnershipInput>>({
      query: ({ workspaceId, ...body }) => ({
        url: `/workspaces/${workspaceId}/transfer-ownership`,
        method: 'POST',
        body,
      }),
      invalidatesTags: ['Workspace', 'Me', 'Member'],
    }),
    deleteWorkspace: build.mutation<unknown, ForWorkspace<DeleteWorkspaceInput>>({
      query: ({ workspaceId, ...body }) => ({
        url: `/workspaces/${workspaceId}`,
        method: 'DELETE',
        body,
      }),
      invalidatesTags: ['Workspace', 'Me'],
    }),
    restoreWorkspace: build.mutation<unknown, string>({
      query: (id) => ({ url: `/workspaces/${id}/restore`, method: 'POST' }),
      invalidatesTags: ['Workspace', 'Me'],
    }),
    leaveWorkspace: build.mutation<unknown, string>({
      query: (id) => ({ url: `/workspaces/${id}/leave`, method: 'POST' }),
      invalidatesTags: ['Me'],
    }),
  }),
});

export const {
  useGetWorkspaceQuery,
  useCreateWorkspaceMutation,
  useCheckSlugQuery,
  useUpdateWorkspaceMutation,
  useSetBusinessHoursMutation,
  useTransferOwnershipMutation,
  useDeleteWorkspaceMutation,
  useRestoreWorkspaceMutation,
  useLeaveWorkspaceMutation,
} = workspaceApi;
