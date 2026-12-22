// Seven days as thin columns, one measure (DESIGN.md 10.3 throughput).
// Emphasis, not categories: the latest day with a value is the accent, earlier
// days are neutral. Bars are 24 px at most, 4 px rounded at the data end and
// square at the baseline. Each bar's hit area is its whole day band, with a
// tooltip on hover and on keyboard focus. The same numbers are in the table
// twin under the chart, so the tooltip never gates a value.
import { useState } from 'react';
import { dateWords } from '../format';
import { ScrollX } from './ScrollX';

type Point = { day: string; value: number | null };

const W = 336;
const H = 120;
const AXIS = 22;       // x-axis label band, inside the viewBox so nothing scrolls
const TOP = 18;        // room for the direct label above the tallest bar
const LEFT = 36;       // y tick labels

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

const short = (iso: string) => dateWords(iso).split(' ').slice(0, 2).join(' ');

export function DayBars({ points, unit, label, format = (n: number) => n.toLocaleString('en-US') }: {
  points: Point[]; unit: string; label: string; format?: (n: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const values = points.map((p) => p.value ?? 0);
  const max = niceMax(Math.max(...values));
  const plotH = H - AXIS - TOP;
  const band = (W - LEFT) / points.length;
  const barW = Math.min(24, band - 8);
  const y = (v: number) => TOP + plotH - (v / max) * plotH;
  const lastIdx = points.map((p) => p.value != null).lastIndexOf(true);
  const summary = lastIdx >= 0
    ? `${label}. Latest: ${format(points[lastIdx].value as number)} ${unit} on ${dateWords(points[lastIdx].day)}.`
    : `${label}. No runs in the last 7 days.`;

  if (lastIdx < 0) {
    return (
      <figure className="daybars">
        <p className="daybars-empty small subtle">No runs in the last 7 days.</p>
        <figcaption className="small subtle">{label}</figcaption>
      </figure>
    );
  }
  return (
    <figure className="daybars">
      <div className="daybars-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={summary}>
          {/* Recessive hairlines: baseline and the top tick. */}
          <line x1={LEFT} x2={W} y1={y(0)} y2={y(0)} className="daybars-axis" />
          <line x1={LEFT} x2={W} y1={y(max)} y2={y(max)} className="daybars-grid" />
          <text x={LEFT - 6} y={y(max) + 4} className="daybars-tick" textAnchor="end">{format(max)}</text>
          <text x={LEFT - 6} y={y(0) + 4} className="daybars-tick" textAnchor="end">0</text>
          {points.map((p, i) => {
            const cx = LEFT + band * i + band / 2;
            const has = p.value != null && p.value > 0;
            const top = has ? y(p.value as number) : y(0);
            const h = y(0) - top;
            const r = Math.min(4, h);
            const x0 = cx - barW / 2;
            // Rounded data end, square baseline.
            const d = has ? `M${x0},${y(0)} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW - r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${y(0)} Z` : '';
            const valueText = p.value == null ? 'no run' : `${format(p.value)} ${unit}`;
            return (
              <g
                key={p.day}
                tabIndex={0}
                role="img"
                aria-label={`${dateWords(p.day)}: ${valueText}`}
                className={`daybars-day${hover === i ? ' is-hover' : ''}`}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              >
                <rect x={LEFT + band * i} y={0} width={band} height={H} className="daybars-hit" />
                {has && <path d={d} className={i === lastIdx ? 'daybars-bar is-latest' : 'daybars-bar'} />}
                {i === lastIdx && has && <text x={cx} y={top - 5} className="daybars-label" textAnchor="middle">{format(p.value as number)}</text>}
                <text x={cx} y={H - 6} className="daybars-tick" textAnchor="middle">{short(p.day)}</text>
              </g>
            );
          })}
        </svg>
        {hover != null && (
          <div
            className="daybars-tip"
            role="presentation"
            // Beside the bar, inside the plot: to the left of bars on the right half, to the right of the rest.
            style={hover >= points.length / 2
              ? { right: `${(1 - (LEFT + band * hover + band / 2 - barW) / W) * 100}%` }
              : { left: `${((LEFT + band * hover + band / 2 + barW) / W) * 100}%` }}
          >
            <strong>{points[hover].value == null ? 'No run' : format(points[hover].value as number)}</strong>
            <span>{points[hover].value == null ? '' : `${unit}, `}{dateWords(points[hover].day)}</span>
          </div>
        )}
      </div>
      <figcaption className="small subtle">{label}</figcaption>
      <details className="daybars-table">
        <summary className="small">Show as a table</summary>
        <ScrollX label="Daily figures"><table className="table">
          <thead><tr><th scope="col">Day</th><th scope="col" className="num">{unit[0].toUpperCase() + unit.slice(1)}</th></tr></thead>
          <tbody>
            {points.map((p) => <tr key={p.day}><td>{dateWords(p.day)}</td><td className="num">{p.value == null ? 'No run' : format(p.value)}</td></tr>)}
          </tbody>
        </table></ScrollX>
      </details>
    </figure>
  );
}
