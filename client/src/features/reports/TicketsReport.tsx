import type { TicketCreatedAndSolved } from '@deskora/shared';
import { Section } from '../../components/shared/Page';
import { cellClass, headCellClass, rowClass, tableClass } from '../../components/ui/table-styles';
import { PRIORITY_LABELS } from '../../utils/labels';
import { TrendChart } from './charts';
import { useGetTicketsReportQuery } from './report-api';
import { useReportQuery } from './report-context';
import { ReportFrame } from './ReportFrame';
import { CREATED_AND_SOLVED, trendLabels } from './series';

export function TicketsReport() {
  const report = useGetTicketsReportQuery(useReportQuery());
  return (
    <ReportFrame report={report} terms={['created', 'solved']}>
      {({ interval, trend, byPriority, byCategory }) => {
        const { heading, labelOf, note } = trendLabels(interval);
        return (
          <>
            <Section title="Created and solved" description={note}>
              <TrendChart
                title="Tickets created and solved over time"
                labelHeading={heading}
                series={CREATED_AND_SOLVED}
                rows={trend.map(({ date, ...counts }) => ({ label: labelOf(date), ...counts }))}
              />
            </Section>
            <div className="grid gap-x-5 lg:grid-cols-2">
              <Section title="By priority">
                <Split
                  heading="Priority"
                  rows={byPriority.map((row) => ({ ...row, label: PRIORITY_LABELS[row.priority] }))}
                />
              </Section>
              <Section title="By category">
                {byCategory.length === 0 ? (
                  <p className="text-ink-muted">No tickets in this period.</p>
                ) : (
                  <Split
                    heading="Category"
                    rows={byCategory.map((row) => ({
                      ...row,
                      label: row.category?.name ?? 'No category',
                    }))}
                  />
                )}
              </Section>
            </div>
          </>
        );
      }}
    </ReportFrame>
  );
}

/** A table whose first number also has a bar, to compare the rows at a glance. */
function Split({
  heading,
  rows,
}: {
  heading: string;
  rows: (TicketCreatedAndSolved & { label: string })[];
}) {
  const most = Math.max(1, ...rows.map(({ created }) => created));
  return (
    <table className={tableClass}>
      <thead>
        <tr>
          <th scope="col" className={`${headCellClass} pl-0`}>
            {heading}
          </th>
          <th scope="col" className={`${headCellClass} w-1/2`}>
            Created
          </th>
          <th scope="col" className={`${headCellClass} pr-0 text-right`}>
            Solved
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, created, solved }) => (
          <tr key={label} className={rowClass}>
            <th scope="row" className={`${cellClass} pl-0 font-normal wrap-anywhere`}>
              {label}
            </th>
            <td className={cellClass}>
              <span className="flex items-center gap-2">
                <span className="w-8 shrink-0 text-right tabular-nums">{created}</span>
                <span aria-hidden className="flex-1">
                  <span
                    className="bg-chart-1 block h-2 rounded-r-xs"
                    style={{ width: `${(created / most) * 100}%` }}
                  />
                </span>
              </span>
            </td>
            <td className={`${cellClass} pr-0 text-right tabular-nums`}>{solved}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
