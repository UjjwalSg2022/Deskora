import { Users } from 'lucide-react';
import { Card } from '../../components/shared/Page';
import { EmptyState } from '../../components/shared/states';
import { PerformanceTable } from './PerformanceTable';
import { useGetAgentsReportQuery } from './report-api';
import { useReportQuery } from './report-context';
import { ReportFrame } from './ReportFrame';

export function AgentsReport() {
  const report = useGetAgentsReportQuery(useReportQuery());
  return (
    <ReportFrame
      report={report}
      terms={['agentCredit', 'created', 'solved', 'reply', 'solving', 'promises', 'satisfaction']}
    >
      {({ rows }) =>
        rows.length === 0 ? (
          <Card>
            <EmptyState
              icon={Users}
              title="No agents yet"
              description="Invite the people who answer tickets, and their numbers appear here."
            />
          </Card>
        ) : (
          <PerformanceTable
            title="Numbers for each agent"
            heading="Agent"
            rows={rows.map(({ agent, figures }) => ({
              id: agent?.id ?? 'nobody',
              name: agent?.name ?? 'Nobody assigned',
              figures,
            }))}
          />
        )
      }
    </ReportFrame>
  );
}
