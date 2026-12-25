import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cellClass, headCellClass, rowClass, tableClass } from '../../components/ui/table-styles';

export interface Series<K extends string = string> {
  key: K;
  label: string;
  /** A CSS variable of index.css. */
  color: string;
}

interface ChartProps<K extends string> {
  /** What the chart shows, for people who cannot see it. The table has the numbers. */
  title: string;
  series: Series<K>[];
  rows: ({ label: string } & Record<K, number>)[];
  /** The heading of the first column in the table. */
  labelHeading: string;
}

const HEIGHT = 240;
const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fill: 'var(--color-ink-muted)', fontSize: 12 },
} as const;
const frame = { margin: { top: 8, right: 12, bottom: 0, left: 0 }, accessibilityLayer: false };

/** The colour names, the drawing, and the same numbers as a table. */
function ChartFrame<K extends string>({
  title,
  series,
  rows,
  labelHeading,
  children,
}: ChartProps<K> & { children: ReactNode }) {
  return (
    <div>
      {series.length > 1 && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
          {series.map(({ key, label, color }) => (
            <li key={key} className="text-ink-muted flex items-center gap-1.5 text-xs">
              <span aria-hidden className="size-2.5 rounded-xs" style={{ background: color }} />
              {label}
            </li>
          ))}
        </ul>
      )}
      <div role="img" aria-label={`${title}. The table below has the numbers.`}>
        <ResponsiveContainer width="100%" height={HEIGHT}>
          {children}
        </ResponsiveContainer>
      </div>
      <details className="mt-3">
        <summary className="text-ink-muted hover:text-ink w-fit cursor-pointer text-xs font-medium">
          Show as a table
        </summary>
        <div className="mt-2 max-h-80 overflow-auto" tabIndex={0} role="region" aria-label={title}>
          <table className={tableClass}>
            <thead>
              <tr>
                <th scope="col" className={headCellClass}>
                  {labelHeading}
                </th>
                {series.map(({ key, label }) => (
                  <th key={key} scope="col" className={`${headCellClass} text-right`}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className={rowClass}>
                  <th scope="row" className={`${cellClass} font-normal`}>
                    {row.label}
                  </th>
                  {series.map(({ key }) => (
                    <td key={key} className={`${cellClass} text-right tabular-nums`}>
                      {row[key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

interface TipProps {
  active?: boolean;
  label?: string | number;
  payload?: readonly { payload?: unknown }[];
}

const tipFor = (series: Series[]) =>
  function Tip({ active, label, payload }: TipProps) {
    if (!active || !payload?.[0]) return null;
    const row = payload[0].payload as Record<string, number>;
    return (
      <div className="border-line bg-surface rounded-control shadow-overlay border px-3 py-2 text-xs">
        <p className="mb-1 font-medium">{label}</p>
        {series.map(({ key, label: name, color }) => (
          <p key={key} className="flex items-center gap-2 leading-5">
            <span aria-hidden className="h-0.5 w-3" style={{ background: color }} />
            <span className="font-semibold tabular-nums">{row[key]}</span>
            <span className="text-ink-muted">{name}</span>
          </p>
        ))}
      </div>
    );
  };

export function TrendChart<K extends string>(props: ChartProps<K>) {
  const { series, rows } = props;
  return (
    <ChartFrame {...props}>
      <LineChart data={rows} {...frame}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="label" minTickGap={24} {...axis} />
        <YAxis allowDecimals={false} width={36} {...axis} />
        <Tooltip
          content={tipFor(series)}
          cursor={{ stroke: 'var(--color-line-strong)' }}
          isAnimationActive={false}
        />
        {series.map(({ key, color }) => (
          <Line
            key={key}
            dataKey={key}
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            // One single point has no line, so it needs a dot.
            dot={rows.length === 1 && { r: 4, fill: color }}
            activeDot={{ r: 4, fill: color, stroke: 'var(--color-surface)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ChartFrame>
  );
}

/** Bars next to each other, so each one can be compared from the same baseline. */
export function ColumnChart<K extends string>(props: ChartProps<K>) {
  const { series, rows } = props;
  return (
    <ChartFrame {...props}>
      <BarChart data={rows} barGap={2} {...frame}>
        <CartesianGrid vertical={false} stroke="var(--color-line)" />
        <XAxis dataKey="label" {...axis} />
        <YAxis allowDecimals={false} width={36} {...axis} />
        <Tooltip
          content={tipFor(series)}
          cursor={{ fill: 'var(--color-canvas)' }}
          isAnimationActive={false}
        />
        {series.map(({ key, color }) => (
          <Bar
            key={key}
            dataKey={key}
            fill={color}
            maxBarSize={24}
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartFrame>
  );
}
