import { describe, it, expect } from 'vitest';
import { fitStrengths, rateModels, seededRandom } from '../src/services/bradleyTerry.service.js';

const battle = (modelAId, modelBId, winner) => ({ modelAId, modelBId, winner });

describe('fitStrengths', () => {
  it('recovers known strengths from simulated games', () => {
    // Three models with true logit strengths 1, 0, -1. Generate many games and refit.
    const truth = [1, 0, -1];
    const random = seededRandom(7);
    const games = [];
    for (let i = 0; i < 6000; i++) {
      const a = i % 3;
      const b = (i + 1 + (i % 2)) % 3;
      const p = 1 / (1 + Math.exp(-(truth[a] - truth[b])));
      games.push({ a, b, score: random() < p ? 1 : 0 });
    }
    const beta = fitStrengths(games, 3, { priorSd: Infinity });
    expect(beta[0] - beta[1]).toBeCloseTo(1, 0);
    expect(beta[1] - beta[2]).toBeCloseTo(1, 0);
  });

  it('gives equal strengths when every game is a tie', () => {
    const games = [{ a: 0, b: 1, score: 0.5 }, { a: 1, b: 2, score: 0.5 }, { a: 2, b: 0, score: 0.5 }];
    const beta = fitStrengths(games, 3, { priorSd: 1 });
    for (const b of beta) expect(Math.abs(b)).toBeLessThan(1e-9);
  });

  it('keeps an unbeaten model finite thanks to the prior', () => {
    const games = Array.from({ length: 4 }, () => ({ a: 0, b: 1, score: 1 }));
    const beta = fitStrengths(games, 2, { priorSd: 1 });
    expect(Number.isFinite(beta[0])).toBe(true);
    expect(beta[0]).toBeGreaterThan(beta[1]);
    // 4 wins is real evidence but not certainty: the gap stays well under 3 logits (~520 points)
    expect(beta[0] - beta[1]).toBeLessThan(3);
  });
});

describe('rateModels', () => {
  const ids = [10, 20, 30];

  it('returns null for models without votes and ranks the rest', () => {
    const r = rateModels(ids, [battle(10, 20, 'A'), battle(10, 20, 'A'), battle(20, 10, 'B')], { bootstrap: 50 });
    expect(r.get(30)).toBeNull();
    expect(r.get(10).rank).toBe(1);
    expect(r.get(20).rank).toBe(2);
    expect(r.get(10).votes).toBe(3);
  });

  it('confidence interval contains the point estimate and narrows with more votes', () => {
    const few = [battle(10, 20, 'A'), battle(20, 10, 'A'), battle(10, 20, 'A')];
    const many = Array.from({ length: 40 }, () => few).flat();
    const a = rateModels(ids, few, { bootstrap: 200 }).get(10);
    const b = rateModels(ids, many, { bootstrap: 200 }).get(10);
    expect(a.ciLow).toBeLessThanOrEqual(a.score);
    expect(a.ciHigh).toBeGreaterThanOrEqual(a.score);
    expect(b.ciHigh - b.ciLow).toBeLessThan(a.ciHigh - a.ciLow);
  });

  it('does not depend on the order of the votes (unlike online Elo)', () => {
    const votes = [battle(10, 20, 'A'), battle(20, 30, 'A'), battle(30, 10, 'TIE'), battle(10, 30, 'A'), battle(20, 10, 'B')];
    const forward = rateModels(ids, votes, { bootstrap: 0 });
    const reversed = rateModels(ids, [...votes].reverse(), { bootstrap: 0 });
    for (const id of ids) expect(reversed.get(id).score).toBe(forward.get(id).score);
  });

  it('is deterministic: the same votes give the same intervals on every call', () => {
    const votes = [battle(10, 20, 'A'), battle(20, 30, 'B'), battle(30, 10, 'A')];
    expect(rateModels(ids, votes)).toEqual(rateModels(ids, votes));
  });

  it('ignores battles that reference unknown models or a model against itself', () => {
    const r = rateModels(ids, [battle(10, 99, 'A'), battle(10, 10, 'A')]);
    expect(r.get(10)).toBeNull();
  });
});
