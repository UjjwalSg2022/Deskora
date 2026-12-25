import type { ComparedReport, Figures } from '@deskora/shared';
import { formatLength } from '../../utils/duration';
import { formatShare } from '../../utils/format';
import { compareText, inTime, NONE, satisfaction } from './figures-text';

interface TileSpec {
  label: string;
  /** Null if there is nothing to count, which is not the same as 0. */
  value: (figures: Figures) => number | null;
  write: (value: number) => string;
}

const TILES = {
  created: { label: 'Created', value: (figures) => figures.created, write: String },
  solved: { label: 'Solved', value: (figures) => figures.solved.count, write: String },
  reply: {
    label: 'First reply, median',
    value: (figures) => figures.firstResponse.medianMinutes,
    write: formatLength,
  },
  solving: {
    label: 'Time to solve, median',
    value: (figures) => figures.solved.medianMinutes,
    write: formatLength,
  },
  averageReply: {
    label: 'First reply, average',
    value: (figures) => figures.firstResponse.averageMinutes,
    write: formatLength,
  },
  averageSolving: {
    label: 'Time to solve, average',
    value: (figures) => figures.solved.averageMinutes,
    write: formatLength,
  },
  repliesInTime: {
    label: 'First replies in time',
    value: (figures) => inTime(figures.sla.first_response),
    write: formatShare,
  },
  solvedInTime: {
    label: 'Solved in time',
    value: (figures) => inTime(figures.sla.resolution),
    write: formatShare,
  },
  satisfaction: { label: 'Satisfaction', value: satisfaction, write: formatShare },
} satisfies Record<string, TileSpec>;
export type TileName = keyof typeof TILES;

/** Numbers of a period, each with the same number of the period before. */
export function SummaryTiles({
  report: { current, previous },
  tiles,
  columns = 4,
}: {
  report: ComparedReport;
  tiles: TileName[];
  columns?: 3 | 4;
}) {
  return (
    <dl
      className={`grid gap-3 ${columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 xl:grid-cols-4'}`}
    >
      {tiles.map((name) => {
        const { label, value, write }: TileSpec = TILES[name];
        const now = value(current);
        return (
          <div key={name} className="border-line bg-surface rounded-card border p-4">
            <dt className="text-ink-muted font-medium">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tracking-tight">
              {now === null ? NONE : write(now)}
            </dd>
            <dd className="text-ink-muted mt-1 text-xs">
              {compareText(now, value(previous), write)}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
