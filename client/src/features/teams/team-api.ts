import type {
  ApiSuccess,
  ArchiveTeamInput,
  CreateTeamInput,
  SetTeamMembersInput,
  TeamDetail,
  TeamSummary,
  UpdateTeamInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const one = (response: ApiSuccess<TeamDetail>) => unwrap(response);

const teamApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Archived teams are included, because old tickets and history still name them. */
    listTeams: build.query<TeamSummary[], void>({
      query: () => ({ url: '/teams', params: { includeArchived: 'true' } }),
      transformResponse: (response: ApiSuccess<TeamSummary[]>) => unwrap(response),
      providesTags: ['Team'],
    }),
    getTeam: build.query<TeamDetail, string>({
      query: (id) => `/teams/${id}`,
      transformResponse: one,
      providesTags: ['Team'],
    }),
    createTeam: build.mutation<TeamDetail, CreateTeamInput>({
      query: (body) => ({ url: '/teams', method: 'POST', body }),
      transformResponse: one,
      invalidatesTags: ['Team', 'Member'],
    }),
    updateTeam: build.mutation<TeamDetail, UpdateTeamInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/teams/${id}`, method: 'PATCH', body }),
      transformResponse: one,
      invalidatesTags: ['Team', 'Member', 'Ticket', 'TicketList'],
    }),
    setTeamMembers: build.mutation<TeamDetail, SetTeamMembersInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/teams/${id}/members`, method: 'PUT', body }),
      transformResponse: one,
      // People who leave the team also lose its open tickets.
      invalidatesTags: ['Team', 'Member', 'Ticket', 'TicketList'],
    }),
    archiveTeam: build.mutation<TeamDetail, ArchiveTeamInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/teams/${id}/archive`, method: 'POST', body }),
      transformResponse: one,
      invalidatesTags: ['Team', 'Member', 'Category', 'Ticket', 'TicketList'],
    }),
  }),
});

export const {
  useListTeamsQuery,
  useGetTeamQuery,
  useCreateTeamMutation,
  useUpdateTeamMutation,
  useSetTeamMembersMutation,
  useArchiveTeamMutation,
} = teamApi;
