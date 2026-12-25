import type {
  AgentsReport,
  ApiSuccess,
  ComparedReport,
  CsatReport,
  ReportQuery,
  SlaReport,
  TeamsReport,
  TicketsReport,
} from '@deskora/shared';
import { baseApi, unwrap } from '../../services/base-api';

const reportApi = baseApi.injectEndpoints({
  endpoints: (build) => {
    const report = <T>(name: string) =>
      build.query<T, ReportQuery>({
        query: (params) => ({ url: `/analytics/${name}`, params }),
        transformResponse: (response: ApiSuccess<T>) => unwrap(response),
      });
    return {
      getOverview: report<ComparedReport>('overview'),
      getOwnReport: report<ComparedReport>('me'),
      getTicketsReport: report<TicketsReport>('tickets'),
      getAgentsReport: report<AgentsReport>('agents'),
      getTeamsReport: report<TeamsReport>('teams'),
      getSlaReport: report<SlaReport>('sla'),
      getCsatReport: report<CsatReport>('csat'),
    };
  },
});

export const {
  useGetOverviewQuery,
  useGetOwnReportQuery,
  useGetTicketsReportQuery,
  useGetAgentsReportQuery,
  useGetTeamsReportQuery,
  useGetSlaReportQuery,
  useGetCsatReportQuery,
} = reportApi;
