import type { Figures } from '@deskora/shared';
import type { ReactNode } from 'react';
import { Card } from '../../components/shared/Page';
import { cellClass, headCellClass, rowClass, tableClass } from '../../components/ui/table-styles';
import { inTime, lengthText, satisfaction, shareText } from './figures-text';

const COLUMNS: [heading: string, write: (figures: Figures) => string | number][] = [
  ['Created', ({ created }) => created],
  ['Solved', ({ solved }) => solved.count],
  ['First reply, median', ({ firstResponse }) => lengthText(firstResponse.medianMinutes)],
  ['Time to solve, median', ({ solved }) => lengthText(solved.medianMinutes)],
  ['Replies in time', ({ sla }) => shareText(inTime(sla.first_response))],
  ['Solved in time', ({ sla }) => shareText(inTime(sla.resolution))],
  ['Satisfaction', (figures) => shareText(satisfaction(figures))],
  ['Ratings', ({ ratings }) => ratings.count],
];

export interface PerformanceRow {
  id: string;
  name: ReactNode;
  figures: Figures;
}

/** One row for each agent or team. */
export function PerformanceTable({
  title,
  heading,
  rows,
}: {
  title: string;
  heading: string;
  rows: PerformanceRow[];
}) {
  return (
    <Card>
      <div role="region" aria-label={title} tabIndex={0} className="overflow-x-auto">
        <table className={tableClass}>
          <thead>
            <tr>
              <th scope="col" className={headCellClass}>
                {heading}
              </th>
              {COLUMNS.map(([column]) => (
                <th key={column} scope="col" className={`${headCellClass} text-right`}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, name, figures }) => (
              <tr key={id} className={rowClass}>
                <th scope="row" className={`${cellClass} min-w-32 font-medium`}>
                  {name}
                </th>
                {COLUMNS.map(([column, write]) => (
                  <td
                    key={column}
                    className={`${cellClass} text-right whitespace-nowrap tabular-nums`}
                  >
                    {write(figures)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
