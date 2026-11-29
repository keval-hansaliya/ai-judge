/** Small numeric helpers shared by charts. */

/** Nice round tick values between min and max (about `count` of them). */
export function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).reduce((best, st) => (Math.abs(st - raw) < Math.abs(best - raw) ? st : best));
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(Math.round(v));
  return ticks;
}


/** Position of v between min and max as a CSS percentage, clamped to the track. */
export const pct = (v, min, max) => `${Math.min(100, Math.max(0, ((v - min) / (max - min || 1)) * 100))}%`;

/** Spearman rank correlation (ties share their average rank). 1 = same order, -1 = reversed. */
export function spearman(xs, ys) {
  const rank = (v) => {
    const order = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
    const r = new Array(v.length);
    for (let i = 0; i < order.length;) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
      for (let k = i; k <= j; k++) r[order[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(rx);
  const my = mean(ry);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < rx.length; i++) {
    num += (rx[i] - mx) * (ry[i] - my);
    dx += (rx[i] - mx) ** 2;
    dy += (ry[i] - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null;
}

/** Axis range covering every interval, with a little padding, snapped to round ticks. */
export function rangeFor(intervals, pad = 0.06) {
  if (!intervals.length) return { min: 900, max: 1100 };
  const lo = Math.min(...intervals.map((i) => i.low));
  const hi = Math.max(...intervals.map((i) => i.high));
  const p = Math.max(10, (hi - lo) * pad);
  return { min: Math.floor((lo - p) / 10) * 10, max: Math.ceil((hi + p) / 10) * 10 };
}
