import { cx } from './cx.js';
import { pct } from './stats.js';
import s from './IntervalPlot.module.css';

/** The axis row that sits above a column of interval plots. */
export function IntervalAxis({ min, max, ticks }) {
  return (
    <div className={s.axis} aria-hidden="true">
      {ticks.map((t) => (
        <span key={t} className={s.tick} style={{ left: pct(t, min, max) }}>{t}</span>
      ))}
    </div>
  );
}

/**
 * One estimate with its uncertainty: a band from low to high and a dot at the point estimate.
 * Gridlines at the ticks make rows comparable. `degenerate` = no measurable interval (too few votes).
 */
export function IntervalPlot({ point, low, high, min, max, ticks = [], emphasis = false, label }) {
  const degenerate = low === high;
  return (
    <div className={s.plot} role="img" aria-label={label}>
      {ticks.map((t) => <span key={t} className={s.grid} style={{ left: pct(t, min, max) }} />)}
      {!degenerate && (
        <span className={s.band} style={{ left: pct(low, min, max), width: `calc(${pct(high, min, max)} - ${pct(low, min, max)})` }} />
      )}
      <span className={cx(s.dot, emphasis && s.dotEmphasis, degenerate && s.dotHollow)} style={{ left: pct(point, min, max) }} />
    </div>
  );
}
