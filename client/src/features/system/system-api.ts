import type { ApiSuccess, HealthStatus } from '@deskora/shared';
import { baseApi } from '../../services/base-api';

const systemApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getReadiness: build.query<HealthStatus, void>({
      query: () => '/health/ready',
      transformResponse: (response: ApiSuccess<HealthStatus>) => response.data,
    }),
  }),
});

export const { useGetReadinessQuery } = systemApi;
