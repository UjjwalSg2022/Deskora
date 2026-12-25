import { RATING_SCORES, shareOf, type CsatReport } from '@deskora/shared';
import { Star } from 'lucide-react';
import { Card, Section } from '../../components/shared/Page';
import { EmptyState } from '../../components/shared/states';
import { TextLink } from '../../components/shared/TextLink';
import { Stars } from '../../components/ui/Stars';
import { formatDate, plural } from '../../utils/format';
import { useWorkspace } from '../workspace/workspace-context';
import { ColumnChart, TrendChart } from './charts';
import { shareText } from './figures-text';
import { useGetCsatReportQuery } from './report-api';
import { useReportQuery } from './report-context';
import { ReportFrame } from './ReportFrame';
import { RATING_TREND, RATINGS, trendLabels } from './series';

export function SatisfactionReport() {
  const report = useGetCsatReportQuery(useReportQuery());
  return (
    <ReportFrame report={report} terms={['satisfaction']}>
      {({ total, scores, interval, trend, comments }) => {
        if (total.count === 0) {
          return (
            <Card>
              <EmptyState
                icon={Star}
                title="No ratings in this period"
                description="Customers can rate a ticket in the portal once it is solved."
              />
            </Card>
          );
        }
        const { heading, labelOf, note } = trendLabels(interval);
        return (
          <>
            <div className="grid gap-x-5 lg:grid-cols-2">
              <Section title="Satisfaction">
                <p className="mb-5">
                  <span className="block text-3xl font-semibold tracking-tight">
                    {shareText(shareOf(total.positive, total.count))}
                  </span>
                  <span className="text-ink-muted">
                    {plural(total.count, 'rating')}, {total.average?.toFixed(1)} out of 5 on average
                  </span>
                </p>
                <ColumnChart
                  title="How often each rating was given"
                  labelHeading="Rating"
                  series={RATINGS}
                  rows={RATING_SCORES.map((score) => ({
                    label: `${score} of 5`,
                    count: scores[score],
                  }))}
                />
              </Section>
              <Section title="Ratings over time" description={note}>
                <TrendChart
                  title="Ratings over time"
                  labelHeading={heading}
                  series={RATING_TREND}
                  rows={trend.map(({ date, ...counts }) => ({ label: labelOf(date), ...counts }))}
                />
              </Section>
            </div>
            <Comments comments={comments} />
          </>
        );
      }}
    </ReportFrame>
  );
}

function Comments({ comments }: Pick<CsatReport, 'comments'>) {
  const { to } = useWorkspace();
  return (
    <Section title="Latest comments">
      {comments.length === 0 && (
        <p className="text-ink-muted">Nobody wrote a comment in this period.</p>
      )}
      <ul className="divide-line -my-4 divide-y">
        {comments.map(({ id, score, comment, createdAt, ticket, agent }) => (
          <li key={id} className="py-4">
            <Stars score={score} />
            <p className="mt-1.5 leading-6 wrap-anywhere whitespace-pre-wrap">{comment}</p>
            <p className="text-ink-muted mt-1.5 leading-5">
              <TextLink to={to(`tickets/${ticket.number}`)}>
                #{ticket.number} {ticket.subject}
              </TextLink>
              {agent && ` · ${agent.name}`} · {formatDate(createdAt)}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
