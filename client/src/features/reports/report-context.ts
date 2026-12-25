import type { ReportQuery } from '@deskora/shared';
import { useOutletContext } from 'react-router';

/** For pages below ReportsLayout, which has the period and the team. */
export const useReportQuery = () => useOutletContext<ReportQuery>();
