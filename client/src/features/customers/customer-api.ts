import type {
  ApiPage,
  ApiSuccess,
  BlockCustomerInput,
  CreateCustomerInput,
  Customer,
  CustomerDetail,
  ListCustomersQuery,
  UpdateCustomerInput,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const customerApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    listCustomers: build.query<ApiPage<Customer>, Partial<ListCustomersQuery>>({
      query: (params) => ({ url: '/customers', params }),
      providesTags: ['Customer'],
    }),
    getCustomer: build.query<CustomerDetail, string>({
      query: (id) => `/customers/${id}`,
      transformResponse: (response: ApiSuccess<CustomerDetail>) => unwrap(response),
      providesTags: ['Customer'],
    }),
    createCustomer: build.mutation<Customer, CreateCustomerInput>({
      query: (body) => ({ url: '/customers', method: 'POST', body }),
      transformResponse: (response: ApiSuccess<Customer>) => unwrap(response),
      invalidatesTags: ['Customer'],
    }),
    updateCustomer: build.mutation<unknown, UpdateCustomerInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/customers/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Customer', 'Ticket', 'TicketList'],
    }),
    blockCustomer: build.mutation<unknown, BlockCustomerInput & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/customers/${id}/block`, method: 'POST', body }),
      invalidatesTags: ['Customer'],
    }),
    unblockCustomer: build.mutation<unknown, string>({
      query: (id) => ({ url: `/customers/${id}/unblock`, method: 'POST' }),
      invalidatesTags: ['Customer'],
    }),
    deleteCustomer: build.mutation<unknown, string>({
      query: (id) => ({ url: `/customers/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Customer', 'Ticket', 'TicketList'],
    }),
  }),
});

export const {
  useListCustomersQuery,
  useGetCustomerQuery,
  useCreateCustomerMutation,
  useUpdateCustomerMutation,
  useBlockCustomerMutation,
  useUnblockCustomerMutation,
  useDeleteCustomerMutation,
} = customerApi;
