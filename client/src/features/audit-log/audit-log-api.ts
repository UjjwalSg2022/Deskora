import type { ApiCursorPage, AuditLogEntry, ListAuditLogsQuery } from '@deskora/shared';
import { baseApi } from '../../services/base-api';

export type AuditLogFilters = Pick<ListAuditLogsQuery, 'action' | 'actorId' | 'from' | 'to'>;

const auditLogApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    /** Newest first. */
    listAuditLogs: build.infiniteQuery<
      ApiCursorPage<AuditLogEntry>,
      AuditLogFilters,
      string | null
    >({
      infiniteQueryOptions: {
        initialPageParam: null,
        getNextPageParam: ({ meta }) => meta.nextCursor ?? undefined,
      },
      query: ({ queryArg, pageParam: cursor }) => ({
        url: '/audit-logs',
        params: { ...queryArg, limit: 50, cursor: cursor ?? undefined },
      }),
    }),
  }),
});

export const { useListAuditLogsInfiniteQuery } = auditLogApi;
