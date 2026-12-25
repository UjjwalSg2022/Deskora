import { TICKET_STATUSES } from '@deskora/shared';
import { ChartColumn } from 'lucide-react';
import { Card, Section } from '../../components/shared/Page';
import { EmptyState, ErrorState, Splash } from '../../components/shared/states';
import { STATUS_LABELS } from '../../utils/labels';
import { TrendChart } from './charts';
import { useGetOverviewQuery, useGetTicketsReportQuery } from './report-api';
import { useReportQuery } from './report-context';
import { ReportFrame } from './ReportFrame';
import { CREATED_AND_SOLVED, trendLabels } from './series';
import { SummaryTiles } from './SummaryTiles';

export function OverviewReport() {
  const report = useGetOverviewQuery(useReportQuery());
  return (
    <ReportFrame
      report={report}
      terms={['created', 'solved', 'reply', 'solving', 'median', 'promises', 'satisfaction']}
    >
      {(data) => {
        const { created, solved, ratings, byStatus } = data.current;
        if (created + solved.count + ratings.count === 0) {
          return (
            <Card>
              <EmptyState
                icon={ChartColumn}
                title="Nothing happened in this period"
                description="Choose other days, or come back when there are tickets."
              />
            </Card>
          );
        }
        return (
          <>
            <SummaryTiles
              report={data}
              columns={3}
              tiles={[
                'created',
                'solved',
                'satisfaction',
                'reply',
                'averageReply',
                'repliesInTime',
                'solving',
                'averageSolving',
                'solvedInTime',
              ]}
            />
            <div className="mt-5">
              <Section
                title="Where the created tickets stand now"
                description={`Of ${created} created in this period.`}
              >
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                  {TICKET_STATUSES.map((status) => (
                    <div key={status}>
                      <dt className="text-ink-muted">{STATUS_LABELS[status]}</dt>
                      <dd className="mt-0.5 text-lg font-semibold tabular-nums">
                        {byStatus[status]}
                      </dd>
                    </div>
                  ))}
                </dl>
              </Section>
              <Trend />
            </div>
          </>
        );
      }}
    </ReportFrame>
  );
}

function Trend() {
  const { data, error, refetch } = useGetTicketsReportQuery(useReportQuery());
  if (!data) {
    return error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />;
  }
  const { heading, labelOf, note } = trendLabels(data.interval);
  return (
    <Section title="Created and solved" description={note}>
      <TrendChart
        title="Tickets created and solved over time"
        labelHeading={heading}
        series={CREATED_AND_SOLVED}
        rows={data.trend.map(({ date, ...counts }) => ({ label: labelOf(date), ...counts }))}
      />
    </Section>
  );
}
