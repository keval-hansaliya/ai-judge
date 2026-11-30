/**
 * Small hand-built SVG charts for the Findings page. Each mark has a <title> (hover tooltip),
 * every chart has a visible legend or direct labels, and the page offers each as a table too.
 */
import s from './Findings.module.css';

const W = 720;

/** Rank ranges: a wide light bar for Elo (order-shuffled) and a narrow dark bar for Bradley–Terry. */
export function RankRangeChart({ models }) {
  const rowH = 30;
  const left = 190;
  const right = 24;
  const top = 34;
  const maxRank = Math.max(...models.map((m) => Math.max(m.eloRankHigh, m.btRankHigh)));
  const x = (r) => left + ((r - 1) / (maxRank - 1 || 1)) * (W - left - right);
  const ticks = [1, 5, 10, 15, 20, 25, 30, 35].filter((t) => t <= maxRank);
  const h = top + models.length * rowH + 30;
  return (
    <div className={s.chartScroll} tabIndex={0} role="group" aria-label="Rank range of each model under Elo with shuffled vote order versus Bradley–Terry">
    <svg viewBox={`0 0 ${W} ${h}`} className={s.svg} role="img" aria-label="Rank range of each model under Elo with shuffled vote order versus Bradley–Terry">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={top - 6} y2={h - 26} className={s.grid} />
          <text x={x(t)} y={h - 10} className={s.tickLabel} textAnchor="middle">{t}</text>
        </g>
      ))}
      <text x={left} y={14} className={s.axisTitle}>Rank (1 = best). Wider bar = less certain.</text>
      {models.map((m, i) => {
        const y = top + i * rowH + rowH / 2;
        return (
          <g key={m.model}>
            <text x={left - 12} y={y + 4} className={s.rowLabel} textAnchor="end">{m.model}</text>
            <rect x={x(m.eloRankLow) - 4} width={Math.max(8, x(m.eloRankHigh) - x(m.eloRankLow) + 8)} y={y - 7} height={14} rx={7} className={s.eloBar}>
              <title>{`${m.model}: Elo rank ${m.eloRankLow}–${m.eloRankHigh} depending on vote order`}</title>
            </rect>
            <rect x={x(m.btRankLow) - 3} width={Math.max(6, x(m.btRankHigh) - x(m.btRankLow) + 6)} y={y - 3} height={6} rx={3} className={s.btBar}>
              <title>{`${m.model}: Bradley–Terry rank ${m.btRankLow}–${m.btRankHigh} (95%)`}</title>
            </rect>
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/** Rank agreement with the full ranking as votes grow (log x). Marks where this arena is today. */
export function VotesNeededChart({ curve, current }) {
  const h = 300;
  const pad = { l: 52, r: 24, t: 20, b: 44 };
  const xs = curve.map((c) => c.votes);
  const lx = (v) => Math.log10(v);
  const x0 = lx(Math.min(...xs) / 1.6);
  const x1 = lx(Math.max(...xs));
  const x = (v) => pad.l + ((lx(Math.max(1, v)) - x0) / (x1 - x0)) * (W - pad.l - pad.r);
  const y = (r) => pad.t + (1 - (r + 0.4) / 1.4) * (h - pad.t - pad.b); // axis from -0.4 to 1.0
  const line = (key) => curve.map((c, i) => `${i ? 'L' : 'M'}${x(c.votes)},${y(c[key])}`).join(' ');
  const yTicks = [-0.4, 0, 0.5, 0.85, 1];
  return (
    <div className={s.chartScroll} tabIndex={0} role="group" aria-label="Rank correlation with the full ranking versus number of votes">
    <svg viewBox={`0 0 ${W} ${h}`} className={s.svg} role="img" aria-label="Rank correlation with the full ranking versus number of votes">
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0.85 ? s.target : s.grid} />
          <text x={pad.l - 8} y={y(t) + 4} className={s.tickLabel} textAnchor="end">{t}</text>
        </g>
      ))}
      <text x={pad.l + 8} y={y(0.85) - 6} className={s.targetLabel}>0.85: order mostly settled</text>
      {curve.map((c) => (
        <text key={c.votes} x={x(c.votes)} y={h - pad.b + 18} className={s.tickLabel} textAnchor="middle">{c.votes.toLocaleString()}</text>
      ))}
      <text x={(pad.l + W - pad.r) / 2} y={h - 6} className={s.axisTitle} textAnchor="middle">Votes (log scale)</text>
      <path d={line('worst')} className={s.lineWorst} />
      <path d={line('mean')} className={s.lineMean} />
      {curve.map((c) => (
        <g key={c.votes}>
          <circle cx={x(c.votes)} cy={y(c.mean)} r={5} className={s.point} />
          <circle cx={x(c.votes)} cy={y(c.mean)} r={14} className={s.hit}>
            <title>{`${c.votes.toLocaleString()} votes: average ${c.mean}, worst of 20 draws ${c.worst}`}</title>
          </circle>
        </g>
      ))}
      <text x={x(xs.at(-1)) - 4} y={y(curve.at(-1).mean) - 12} className={s.directLabel} textAnchor="end">Average of 20 draws</text>
      <text x={x(xs[2])} y={y(curve[2].worst) + 18} className={s.directLabelMuted}>Worst draw</text>
      {current > 0 && (() => {
        const off = current < Math.min(...xs) / 1.6;
        const cx = off ? pad.l : x(current);
        return (
          <g>
            <line x1={cx} x2={cx} y1={pad.t + 26} y2={h - pad.b} className={s.here} />
            <text x={cx + 6} y={pad.t + 40} className={s.hereLabel}>
              {off ? '← ' : ''}This arena: {current} real {current === 1 ? 'vote' : 'votes'}
            </text>
          </g>
        );
      })()}
    </svg>
    </div>
  );
}

/** Horizontal bars for agreement rates, labelled directly. */
export function AgreementBars({ rows }) {
  const left = 230;
  const rowH = 44;
  const h = rows.length * rowH + 10;
  const x = (v) => left + v * (W - left - 70);
  return (
    <div className={s.chartScroll} tabIndex={0} role="group" aria-label="Agreement rates, ties excluded">
    <svg viewBox={`0 0 ${W} ${h}`} className={s.svg} role="img" aria-label="Agreement rates, ties excluded">
      {[0.5, 1].map((t) => <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={h - 6} className={s.grid} />)}
      {rows.map((r, i) => {
        const y = i * rowH + 12;
        return (
          <g key={r.pair}>
            <text x={left - 12} y={y + 15} className={s.rowLabel} textAnchor="end">{r.pair}</text>
            <rect x={left} y={y} width={x(r.withoutTies) - left} height={22} rx={4} className={i === 2 ? s.barMuted : s.bar}>
              <title>{`${r.pair}: ${(r.withoutTies * 100).toFixed(1)}% agreement, ties excluded`}</title>
            </rect>
            <text x={x(r.withoutTies) + 8} y={y + 16} className={s.valueLabel}>{(r.withoutTies * 100).toFixed(1)}%</text>
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/** This arena's rating vs LMArena's, one dot per model with direct labels. */
export function ScatterChart({ points }) {
  const h = 340;
  const pad = { l: 60, r: 30, t: 20, b: 48 };
  const xsV = points.map((p) => p.lm);
  const ysV = points.map((p) => p.ours);
  const xr = [Math.min(...xsV) - 15, Math.max(...xsV) + 15];
  const yr = [Math.min(...ysV) - 30, Math.max(...ysV) + 30];
  const x = (v) => pad.l + ((v - xr[0]) / (xr[1] - xr[0])) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - yr[0]) / (yr[1] - yr[0])) * (h - pad.t - pad.b);
  const labels = placeLabels(points.map((p) => ({ key: p.name, text: p.short, cx: x(p.lm), cy: y(p.ours) })));
  return (
    <div className={s.chartScroll} tabIndex={0} role="group" aria-label="This arena's rating against LMArena's rating">
    <svg viewBox={`0 0 ${W} ${h}`} className={s.svg} role="img" aria-label="This arena's rating against LMArena's rating">
      <line x1={pad.l} x2={W - pad.r} y1={h - pad.b} y2={h - pad.b} className={s.axis} />
      <line x1={pad.l} x2={pad.l} y1={pad.t} y2={h - pad.b} className={s.axis} />
      <text x={(pad.l + W - pad.r) / 2} y={h - 8} className={s.axisTitle} textAnchor="middle">LMArena rating (millions of votes)</text>
      <text x={14} y={(pad.t + h - pad.b) / 2} className={s.axisTitle} textAnchor="middle" transform={`rotate(-90 14 ${(pad.t + h - pad.b) / 2})`}>This arena’s rating</text>
      {points.map((p) => (
        <g key={p.name}>
          <circle cx={x(p.lm)} cy={y(p.ours)} r={6} className={s.point} />
          <circle cx={x(p.lm)} cy={y(p.ours)} r={14} className={s.hit}>
            <title>{`${p.name}: ${p.ours} here, ${p.lm} on LMArena`}</title>
          </circle>
          <text x={labels[p.name].x} y={labels[p.name].y} textAnchor={labels[p.name].anchor} className={s.pointLabel}>{p.short}</text>
        </g>
      ))}
    </svg>
    </div>
  );
}

/**
 * Direct labels for scatter points. Each label tries a few spots around its own dot (right, left,
 * below, above) and takes the first that stays inside the chart and clears every dot and every label
 * already placed. Widths are estimated (12px text, about 6.6px a character), close enough to keep
 * labels apart.
 */
function placeLabels(items) {
  const h = 14; // label box height
  const dotR = 8;
  const boxes = [];
  const out = {};
  const clear = (b, self) =>
    b.x0 >= 0 && b.x1 <= W &&
    !boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0) &&
    !items.some((d) => d !== self && d.cx + dotR > b.x0 && d.cx - dotR < b.x1 && d.cy + dotR > b.y0 && d.cy - dotR < b.y1);
  for (const it of [...items].sort((a, b) => a.cy - b.cy || a.cx - b.cx)) {
    const w = it.text.length * 6.6;
    const spots = [
      { x0: it.cx + 9, base: it.cy + 4 },
      { x0: it.cx - 9 - w, base: it.cy + 4 },
      { x0: it.cx - w / 2, base: it.cy + 20 },
      { x0: it.cx - w / 2, base: it.cy - 12 },
      { x0: it.cx + 9, base: it.cy + 19 },
      { x0: it.cx - 9 - w, base: it.cy + 19 },
    ].map((s) => ({ ...s, x1: s.x0 + w, y0: s.base - h + 3, y1: s.base + 3 }));
    const pick = spots.find((s) => clear(s, it)) ?? spots[0];
    boxes.push(pick);
    out[it.key] = { x: pick.x0, y: pick.base, anchor: 'start' };
  }
  return out;
}
