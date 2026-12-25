import { Navigate, NavLink, Outlet, useLocation, useMatch, useSearchParams } from 'react-router';
import { Page } from '../components/shared/Page';
import { ErrorState, Splash } from '../components/shared/states';
import { inlineSelectClass } from '../components/ui/control-styles';
import {
  PERIODS,
  rangeOf,
  readReportFilters,
  todayIn,
  toReportQuery,
  writeReportFilters,
  type ReportFilters,
} from '../features/reports/report-period';
import { useReportPages } from '../features/reports/reports-pages';
import { useListTeamsQuery } from '../features/teams/team-api';
import { NoPermission } from '../features/workspace/SettingsHome';
import { useGetWorkspaceQuery } from '../features/workspace/workspace-api';
import { useWorkspace } from '../features/workspace/workspace-context';

export function ReportsLayout() {
  const pages = useReportPages();
  const { pathname, search } = useLocation();
  const { to, workspace } = useWorkspace();
  const isIndex = useMatch('/app/:orgSlug/reports');
  const { data, error, refetch } = useGetWorkspaceQuery(workspace.id);

  if (!pages) return <Splash />;
  if (isIndex && pages[0]) {
    return <Navigate to={{ pathname: to(`reports/${pages[0].path}`), search }} replace />;
  }
  const page = pages.find(({ path }) => pathname === to(`reports/${path}`));
  if (!page) return <NoPermission />;
  return (
    <>
      <nav
        aria-label="Reports"
        className="border-line bg-surface sticky top-13 z-20 flex gap-1 overflow-x-auto border-b px-3 sm:px-5 lg:top-0"
      >
        {pages.map(({ path, label }) => (
          <NavLink
            key={path}
            // The period and the team stay the same from one report to the next.
            to={{ pathname: to(`reports/${path}`), search }}
            className={({ isActive }) =>
              'flex h-11 items-center border-b-2 px-2 font-medium whitespace-nowrap focus-visible:-outline-offset-2 ' +
              (isActive
                ? 'border-accent text-ink'
                : 'text-ink-muted hover:text-ink border-transparent')
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
      <Page title={`${page.label} report`}>
        {!data &&
          (error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <Splash />)}
        {data && <FilteredReport timezone={data.timezone} hasTeams={page.path !== 'teams'} />}
      </Page>
    </>
  );
}

/** One row of filters above everything that they change. */
function FilteredReport({ timezone, hasTeams }: { timezone: string; hasTeams: boolean }) {
  const [params, setParams] = useSearchParams();
  const { data: teams = [] } = useListTeamsQuery();
  const today = todayIn(timezone);
  const read = readReportFilters(params);
  const filters = hasTeams ? read : { ...read, team: '' };
  const range = rangeOf(filters, today);
  const { query, problem } = toReportQuery(filters, today);
  const change = (changes: Partial<ReportFilters>) =>
    setParams(writeReportFilters({ ...read, ...range, ...changes }), { replace: true });

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <select
          aria-label="Period"
          value={filters.period}
          onChange={(event) => change({ period: event.target.value as ReportFilters['period'] })}
          className={inlineSelectClass}
        >
          {Object.entries(PERIODS).map(([name, { label }]) => (
            <option key={name} value={name}>
              {label}
            </option>
          ))}
          <option value="custom">Other days</option>
        </select>
        {filters.period === 'custom' &&
          (['from', 'to'] as const).map((name) => (
            <input
              key={name}
              type="date"
              aria-label={name === 'from' ? 'First day' : 'Last day'}
              value={filters[name]}
              onChange={(event) => change({ [name]: event.target.value })}
              className={inlineSelectClass}
            />
          ))}
        {hasTeams && teams.length > 1 && (
          <select
            aria-label="Team"
            value={filters.team}
            onChange={(event) => change({ team: event.target.value })}
            className={`${inlineSelectClass} max-w-52`}
          >
            <option value="">All teams</option>
            {teams.map(({ id, name, archivedAt }) => (
              <option key={id} value={id}>
                {archivedAt ? `${name} (archived)` : name}
              </option>
            ))}
          </select>
        )}
        <p className="text-ink-muted text-xs">Days in {timezone}</p>
      </div>
      {problem !== undefined && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      {query && <Outlet context={query} />}
    </>
  );
}
