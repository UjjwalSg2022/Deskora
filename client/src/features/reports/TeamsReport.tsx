import { PerformanceTable } from './PerformanceTable';
import { useGetTeamsReportQuery } from './report-api';
import { useReportQuery } from './report-context';
import { ReportFrame } from './ReportFrame';

export function TeamsReport() {
  const report = useGetTeamsReportQuery(useReportQuery());
  return (
    <ReportFrame
      report={report}
      terms={['teamCredit', 'created', 'solved', 'reply', 'solving', 'promises', 'satisfaction']}
    >
      {({ rows }) => (
        <PerformanceTable
          title="Numbers for each team"
          heading="Team"
          rows={rows.map(({ team, archived, figures }) => ({
            id: team.id,
            name: archived ? `${team.name} (archived)` : team.name,
            figures,
          }))}
        />
      )}
    </ReportFrame>
  );
}
