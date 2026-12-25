import type {
  ApiSuccess,
  ChangePasswordInput,
  CurrentUser,
  EmailOnlyInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  SessionSummary,
  SignInResult,
  SwitchWorkspaceResult,
  UpdateProfileInput,
  UserProfile,
  VerifyEmailInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';
import { refreshSession } from '../../services/base-query';
import { signedIn, signedOut } from './session-slice';

export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Runs when the app opens, and when a live connection needs a new access token. */
    startSession: build.mutation<null, void>({
      queryFn: async (_arg, api) => {
        const error = await refreshSession(api);
        return error ? { error } : { data: null };
      },
    }),
    login: build.mutation<SignInResult, LoginInput>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<SignInResult>) => unwrap(response),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(({ data }) => dispatch(signedIn(data))).catch(() => undefined);
      },
    }),
    register: build.mutation<unknown, RegisterInput>({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
    }),
    verifyEmail: build.mutation<SignInResult, VerifyEmailInput>({
      query: (body) => ({ url: '/auth/verify-email', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<SignInResult>) => unwrap(response),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(({ data }) => dispatch(signedIn(data))).catch(() => undefined);
      },
    }),
    resendVerification: build.mutation<unknown, EmailOnlyInput>({
      query: (body) => ({ url: '/auth/resend-verification', method: 'POST', body }),
    }),
    forgotPassword: build.mutation<unknown, EmailOnlyInput>({
      query: (body) => ({ url: '/auth/forgot-password', method: 'POST', body }),
    }),
    resetPassword: build.mutation<unknown, ResetPasswordInput>({
      query: (body) => ({ url: '/auth/reset-password', method: 'POST', body }),
    }),
    logout: build.mutation<unknown, void>({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(() => dispatch(signedOut('logout'))).catch(() => undefined);
      },
    }),
    switchWorkspace: build.mutation<SwitchWorkspaceResult, string>({
      query: (organizationId) => ({
        url: '/auth/switch-workspace',
        method: 'POST',
        body: { organizationId },
      }),
      transformResponse: (response: ApiSuccess<SwitchWorkspaceResult>) => unwrap(response),
      onQueryStarted: (_arg, { dispatch, queryFulfilled }) => {
        queryFulfilled.then(({ data }) => dispatch(signedIn(data))).catch(() => undefined);
      },
    }),
    getMe: build.query<CurrentUser, void>({
      query: () => '/auth/me',
      transformResponse: (response: ApiSuccess<CurrentUser>) => unwrap(response),
      providesTags: ['Me'],
    }),
    updateProfile: build.mutation<UserProfile, UpdateProfileInput>({
      query: (body) => ({ url: '/auth/me', method: 'PATCH', body }),
      transformResponse: (response: ApiSuccess<UserProfile>) => unwrap(response),
      invalidatesTags: ['Me', 'Member'],
    }),
    changePassword: build.mutation<unknown, ChangePasswordInput>({
      query: (body) => ({ url: '/auth/change-password', method: 'POST', body }),
      invalidatesTags: ['Session'],
    }),
    listSessions: build.query<SessionSummary[], void>({
      query: () => '/auth/sessions',
      transformResponse: (response: ApiSuccess<SessionSummary[]>) => unwrap(response),
      providesTags: ['Session'],
    }),
    endSession: build.mutation<unknown, string>({
      query: (id) => ({ url: `/auth/sessions/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Session'],
    }),
    endOtherSessions: build.mutation<unknown, void>({
      query: () => ({ url: '/auth/sessions', method: 'DELETE' }),
      invalidatesTags: ['Session'],
    }),
  }),
});

export const {
  useStartSessionMutation,
  useLoginMutation,
  useRegisterMutation,
  useVerifyEmailMutation,
  useResendVerificationMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
  useLogoutMutation,
  useSwitchWorkspaceMutation,
  useGetMeQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
  useListSessionsQuery,
  useEndSessionMutation,
  useEndOtherSessionsMutation,
} = authApi;
