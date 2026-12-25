import type {
  AcceptInvitationInput,
  ApiPage,
  ApiSuccess,
  CreateInvitationInput,
  Invitation,
  InvitationPreview,
  ListMembersQuery,
  Member,
  MemberCard,
  SignInResult,
  UpdateMemberInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

type InWorkspace<T = object> = T & { workspaceId: string };

export const memberApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Owners and admins get full members. Agents get names, teams and presence. */
    listMembers: build.query<ApiPage<Member | MemberCard>, InWorkspace<Partial<ListMembersQuery>>>({
      query: ({ workspaceId, ...params }) => ({
        url: `/workspaces/${workspaceId}/members`,
        params,
      }),
      providesTags: ['Member'],
    }),
    updateMember: build.mutation<Member, InWorkspace<UpdateMemberInput & { id: string }>>({
      query: ({ workspaceId, id, ...body }) => ({
        url: `/workspaces/${workspaceId}/members/${id}`,
        method: 'PATCH',
        body,
      }),
      transformResponse: (response: ApiSuccess<Member>) => unwrap(response),
      // Someone who loses a team or access also loses their open tickets and invitations.
      invalidatesTags: ['Member', 'Team', 'Ticket', 'TicketList', 'Invitation'],
    }),
    removeMember: build.mutation<unknown, InWorkspace<{ id: string }>>({
      query: ({ workspaceId, id }) => ({
        url: `/workspaces/${workspaceId}/members/${id}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Member', 'Team', 'Ticket', 'TicketList', 'Invitation'],
    }),
    listInvitations: build.query<Invitation[], InWorkspace>({
      query: ({ workspaceId }) => ({
        url: `/workspaces/${workspaceId}/invitations`,
        params: { status: 'pending' },
      }),
      transformResponse: (response: ApiSuccess<Invitation[]>) => unwrap(response),
      providesTags: ['Invitation'],
    }),
    createInvitation: build.mutation<Invitation, InWorkspace<CreateInvitationInput>>({
      query: ({ workspaceId, ...body }) => ({
        url: `/workspaces/${workspaceId}/invitations`,
        method: 'POST',
        body,
      }),
      transformResponse: (response: ApiSuccess<Invitation>) => unwrap(response),
      invalidatesTags: ['Invitation'],
    }),
    resendInvitation: build.mutation<unknown, InWorkspace<{ id: string }>>({
      query: ({ workspaceId, id }) => ({
        url: `/workspaces/${workspaceId}/invitations/${id}/resend`,
        method: 'POST',
      }),
      invalidatesTags: ['Invitation'],
    }),
    revokeInvitation: build.mutation<unknown, InWorkspace<{ id: string }>>({
      query: ({ workspaceId, id }) => ({
        url: `/workspaces/${workspaceId}/invitations/${id}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Invitation'],
    }),
    /** A POST, so that the token stays out of server logs, but it only reads. */
    previewInvitation: build.query<InvitationPreview, string>({
      query: (token) => ({ url: '/invitations/preview', method: 'POST', body: { token } }),
      transformResponse: (response: ApiSuccess<InvitationPreview>) => unwrap(response),
    }),
    acceptInvitation: build.mutation<SignInResult, AcceptInvitationInput>({
      query: (body) => ({ url: '/invitations/accept', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<SignInResult>) => unwrap(response),
    }),
  }),
});

export const {
  useListMembersQuery,
  useUpdateMemberMutation,
  useRemoveMemberMutation,
  useListInvitationsQuery,
  useCreateInvitationMutation,
  useResendInvitationMutation,
  useRevokeInvitationMutation,
  usePreviewInvitationQuery,
  useAcceptInvitationMutation,
} = memberApi;
