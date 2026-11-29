/**
 * Bradley-Terry ratings with bootstrap confidence intervals.
 *
 * Why not online Elo: Elo updates one vote at a time, so the final ratings depend on the ORDER
 * the votes arrived in. On 57k real Chatbot Arena votes, replaying the same votes in random
 * orders moved a model by a median of 27 rank places (experiments/results/summary.md).
 * Bradley-Terry fits all votes at once, so the same votes always give the same ratings.
 *
 * Model: P(A beats B) = 1 / (1 + exp(-(beta_A - beta_B))). A tie counts as half a win for each.
 *
 * Prior: each beta has a Gaussian prior N(0, priorSd^2) on the logit scale. With few votes the
 * plain maximum-likelihood fit sends an unbeaten model to +infinity; the prior pulls models with
 * little evidence towards the average (1000), and its effect fades as votes accumulate.
 * priorSd = 1 logit ≈ 174 rating points. priorSd = Infinity gives the plain MLE.
 *
 * Scores are reported on the familiar Elo scale: 1000 + beta * 400 / ln(10).
 */

const SCALE = 400 / Math.log(10);

/** Small deterministic PRNG (mulberry32) so the bootstrap gives the same CIs on every request. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Solves H x = g in place (Gaussian elimination with partial pivoting). H is n x n. */
function solve(H, g) {
  const n = g.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(H[r][c]) > Math.abs(H[p][c])) p = r;
    [H[c], H[p]] = [H[p], H[c]];
    [g[c], g[p]] = [g[p], g[c]];
    const d = H[c][c];
    for (let r = c + 1; r < n; r++) {
      const f = H[r][c] / d;
      if (f === 0) continue;
      for (let k = c; k < n; k++) H[r][k] -= f * H[c][k];
      g[r] -= f * g[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = g[r];
    for (let k = r + 1; k < n; k++) s -= H[r][k] * x[k];
    x[r] = s / H[r][r];
  }
  return x;
}

/**
 * Fits strengths for `n` models from games [{ a, b, score }] where a and b are indexes 0..n-1
 * and score is 1 (a won), 0 (b won) or 0.5 (tie). Returns beta on the logit scale.
 * Newton's method: the objective is convex, so it converges in a handful of steps.
 */
export function fitStrengths(games, n, { priorSd = 1, maxIter = 50, tol = 1e-9 } = {}) {
  // A vanishing ridge keeps the Hessian invertible when priorSd = Infinity (strengths are only
  // defined up to a constant; the result is re-centred below).
  const ridge = Number.isFinite(priorSd) ? 1 / (priorSd * priorSd) : 1e-8;
  const beta = new Array(n).fill(0);

  for (let iter = 0; iter < maxIter; iter++) {
    const grad = beta.map((b) => ridge * b);
    const H = Array.from({ length: n }, (_, i) => {
      const row = new Array(n).fill(0);
      row[i] = ridge;
      return row;
    });
    for (const { a, b, score } of games) {
      const p = 1 / (1 + Math.exp(-(beta[a] - beta[b])));
      const r = p - score;
      grad[a] += r;
      grad[b] -= r;
      const w = p * (1 - p);
      H[a][a] += w;
      H[b][b] += w;
      H[a][b] -= w;
      H[b][a] -= w;
    }
    const step = solve(H, grad);
    let maxStep = 0;
    for (let i = 0; i < n; i++) {
      beta[i] -= step[i];
      maxStep = Math.max(maxStep, Math.abs(step[i]));
    }
    if (maxStep < tol) break;
  }

  if (!Number.isFinite(priorSd)) {
    // Plain MLE: centre on the models that actually played.
    const played = new Set(games.flatMap((g) => [g.a, g.b]));
    const mean = [...played].reduce((s, i) => s + beta[i], 0) / Math.max(1, played.size);
    for (let i = 0; i < n; i++) beta[i] -= mean;
  }
  return beta;
}

const toScore = (beta) => 1000 + beta * SCALE;

function percentile(sorted, q) {
  if (sorted.length === 0) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Rank 1 = best. Ties in score share the better rank. */
function ranks(scores) {
  return scores.map((s) => 1 + scores.filter((o) => o > s + 1e-9).length);
}

/**
 * Rates models from voted battles.
 *   modelIds: ids of every model to rate (models without votes get a null rating)
 *   battles:  [{ modelAId, modelBId, winner: 'A' | 'B' | 'TIE' }]
 *   rankAmong: optional ids to rank among (e.g. the current lineup). Every model still informs
 *              the fit, but only these get ranks, so hidden models don't leave gaps (1, 2, 4…).
 * Returns Map(modelId -> { score, ciLow, ciHigh, rank, rankLow, rankHigh, votes })
 */
export function rateModels(modelIds, battles, { priorSd = 1, bootstrap = 200, seed = 42, ci = 0.95, rankAmong = null } = {}) {
  const index = new Map(modelIds.map((id, i) => [id, i]));
  const games = [];
  for (const b of battles) {
    const a = index.get(b.modelAId);
    const c = index.get(b.modelBId);
    if (a === undefined || c === undefined || a === c) continue;
    const score = b.winner === 'A' ? 1 : b.winner === 'B' ? 0 : 0.5;
    games.push({ a, b: c, score });
  }

  const n = modelIds.length;
  const votes = new Array(n).fill(0);
  for (const g of games) { votes[g.a]++; votes[g.b]++; }
  const rated = votes.map((v) => v > 0);
  const rankable = rankAmong ? new Set(rankAmong) : null;
  const ranked = modelIds.map((id, i) => rated[i] && (!rankable || rankable.has(id)));

  const point = fitStrengths(games, n, { priorSd }).map(toScore);
  const pointRanks = ranks(point.map((s, i) => (ranked[i] ? s : -Infinity)));

  // Bootstrap: refit on battles resampled with replacement. The spread of the refits is the
  // uncertainty that comes from having only this many votes.
  const random = seededRandom(seed);
  const bootScores = Array.from({ length: n }, () => []);
  const bootRanks = Array.from({ length: n }, () => []);
  if (games.length > 0) {
    for (let r = 0; r < bootstrap; r++) {
      const sample = Array.from({ length: games.length }, () => games[Math.floor(random() * games.length)]);
      const s = fitStrengths(sample, n, { priorSd }).map(toScore);
      const rk = ranks(s.map((v, i) => (ranked[i] ? v : -Infinity)));
      for (let i = 0; i < n; i++) {
        if (!rated[i]) continue;
        bootScores[i].push(s[i]);
        bootRanks[i].push(rk[i]);
      }
    }
  }

  const lo = (1 - ci) / 2;
  const hi = 1 - lo;
  const out = new Map();
  modelIds.forEach((id, i) => {
    if (!rated[i]) {
      out.set(id, null);
      return;
    }
    const bs = [...bootScores[i]].sort((x, y) => x - y);
    const br = [...bootRanks[i]].sort((x, y) => x - y);
    out.set(id, {
      score: Math.round(point[i]),
      ciLow: Math.round(percentile(bs, lo)),
      ciHigh: Math.round(percentile(bs, hi)),
      rank: pointRanks[i],
      rankLow: Math.round(percentile(br, lo)),
      rankHigh: Math.round(percentile(br, hi)),
      votes: votes[i],
    });
  });
  return out;
}
