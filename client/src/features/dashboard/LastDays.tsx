import { Card } from '../../components/shared/Page';
import { ErrorState } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { SkeletonRows } from '../../components/ui/Skeleton';
import { useGetOverviewQuery, useGetOwnReportQuery } from '../reports/report-api';
import { PERIODS, todayIn } from '../reports/report-period';
import { SummaryTiles } from '../reports/SummaryTiles';
import { useGetWorkspaceQuery } from '../workspace/workspace-api';
import { useWorkspace } from '../workspace/workspace-context';

/** The last 30 days: of the workspace for owners and admins, and of themselves for agents. */
export function LastDays() {
  const { workspace, can, to } = useWorkspace();
  const seesAll = can('analytics.org');
  const { data: details } = useGetWorkspaceQuery(workspace.id);
  const range = PERIODS['30d'].range(todayIn(details?.timezone ?? 'UTC'));
  const all = useGetOverviewQuery(range, { skip: !details || !seesAll });
  const own = useGetOwnReportQuery(range, { skip: !details || seesAll });
  const { data, error, refetch } = seesAll ? all : own;
  const title = seesAll ? 'Last 30 days' : 'Your last 30 days';
  return (
    <section aria-label={title} className="mb-7">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {seesAll && <TextLink to={to('reports')}>See the reports</TextLink>}
      </div>
      {data && (
        <SummaryTiles report={data} tiles={['solved', 'reply', 'repliesInTime', 'satisfaction']} />
      )}
      {!data && (
        <Card>
          {error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <SkeletonRows label="Loading the last 30 days" rows={2} />
          )}
        </Card>
      )}
    </section>
  );
}
