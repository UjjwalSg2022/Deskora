import { SLA_TARGETS, type SlaTarget } from '@deskora/shared';
import { Section } from '../../components/shared/Page';
import { PRIORITY_LABELS } from '../../utils/labels';
import { ColumnChart } from './charts';
import { inTime, shareText } from './figures-text';
import { useGetSlaReportQuery } from './report-api';
import { useReportQuery } from './report-context';
import { ReportFrame } from './ReportFrame';
import { PROMISES } from './series';

const TITLES: Record<SlaTarget, string> = {
  first_response: 'First replies',
  resolution: 'Solutions',
};

export function SlaReport() {
  const report = useGetSlaReportQuery(useReportQuery());
  return (
    <ReportFrame report={report} terms={['promises']}>
      {({ total, byPriority }) => (
        <div className="grid gap-x-5 lg:grid-cols-2">
          {SLA_TARGETS.map((target) => {
            const { met, breached } = total[target];
            return (
              <Section key={target} title={TITLES[target]}>
                <p className="mb-5">
                  <span className="block text-3xl font-semibold tracking-tight">
                    {shareText(inTime(total[target]))}
                  </span>
                  <span className="text-ink-muted">
                    {met + breached === 0
                      ? 'No promise was kept or broken in this period.'
                      : `in time: ${met} of ${met + breached}`}
                  </span>
                </p>
                <ColumnChart
                  title={`${TITLES[target]} in time and too late, by priority`}
                  labelHeading="Priority"
                  series={PROMISES}
                  rows={byPriority.map(({ priority, sla }) => ({
                    label: PRIORITY_LABELS[priority],
                    ...sla[target],
                  }))}
                />
              </Section>
            );
          })}
        </div>
      )}
    </ReportFrame>
  );
}
