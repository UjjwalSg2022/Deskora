import type {
  ApiSuccess,
  CreateSlaPolicyInput,
  SlaPolicy,
  UpdateSlaPolicyInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const slaApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** The default policy comes first. */
    listPolicies: build.query<SlaPolicy[], void>({
      query: () => '/sla-policies',
      transformResponse: (response: ApiSuccess<SlaPolicy[]>) => unwrap(response),
      providesTags: ['SlaPolicy'],
    }),
    createPolicy: build.mutation<unknown, CreateSlaPolicyInput>({
      query: (body) => ({ url: '/sla-policies', method: 'POST', body }),
      invalidatesTags: ['SlaPolicy'],
    }),
    updatePolicy: build.mutation<unknown, UpdateSlaPolicyInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/sla-policies/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['SlaPolicy'],
    }),
    makeDefaultPolicy: build.mutation<unknown, string>({
      query: (id) => ({ url: `/sla-policies/${id}/make-default`, method: 'POST' }),
      invalidatesTags: ['SlaPolicy'],
    }),
    /** Its categories go back to the default policy. */
    deletePolicy: build.mutation<unknown, string>({
      query: (id) => ({ url: `/sla-policies/${id}`, method: 'DELETE' }),
      invalidatesTags: ['SlaPolicy', 'Category'],
    }),
  }),
});

export const {
  useListPoliciesQuery,
  useCreatePolicyMutation,
  useUpdatePolicyMutation,
  useMakeDefaultPolicyMutation,
  useDeletePolicyMutation,
} = slaApi;
