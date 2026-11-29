import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory stand-in for Prisma (no database). Supports the queries the leaderboard makes.
const db = vi.hoisted(() => ({ models: [], battles: [] }));

vi.mock('../src/config/db.js', () => {
  const matches = (b, where = {}) => Object.entries(where).every(([k, v]) =>
    v && typeof v === 'object' && 'not' in v ? b[k] !== v.not : b[k] === v);
  return {
    prisma: {
      model: { findMany: vi.fn(async () => db.models) },
      battle: { findMany: vi.fn(async ({ where }) => db.battles.filter((b) => matches(b, where))) },
    },
    pool: {},
  };
});

// The current lineup: alpha, beta, gamma. "retired" is in the DB but no longer in the lineup.
vi.mock('../src/config/freeModels.js', () => ({
  FREE_MODELS: [
    { modelId: 'alpha', lmarena: 'Alpha-LM' },
    { modelId: 'beta', lmarena: null },
    { modelId: 'gamma', lmarena: 'Gamma-LM' },
  ],
}));

const { getLeaderboard } = await import('../src/controllers/leaderboard.controller.js');
const { isSeededDemoBattle, containsSimulatedText } = await import('../src/services/battleIntegrity.js');

function fakeRes() {
  return {
    statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

async function call(query = {}) {
  const res = fakeRes();
  let error = null;
  await getLeaderboard({ query }, res, (e) => { error = e; });
  return { res, error };
}

let nextId = 1;
const t0 = new Date('2026-11-01T10:00:00Z');
function addBattle({ a, b, winner, category = 'General', seeded = false, text = 'real answer' }) {
  db.battles.push({
    id: nextId++, modelAId: a, modelBId: b, winner, category,
    createdAt: t0,
    votedAt: seeded ? t0 : new Date(t0.getTime() + 60_000),
    responseA: text, responseB: 'other answer', turns: null,
  });
}

beforeEach(() => {
  nextId = 1;
  db.models = [
    { id: 1, name: 'Alpha', provider: 'groq', modelId: 'alpha' },
    { id: 2, name: 'Beta', provider: 'gemini', modelId: 'beta' },
    { id: 3, name: 'Gamma', provider: 'openrouter', modelId: 'gamma' },
  ];
  db.battles = [];
});

describe('battle integrity helpers', () => {
  it('identifies seed-script battles by votedAt === createdAt', () => {
    expect(isSeededDemoBattle({ createdAt: t0, votedAt: t0 })).toBe(true);
    expect(isSeededDemoBattle({ createdAt: t0, votedAt: new Date(t0.getTime() + 1) })).toBe(false);
    expect(isSeededDemoBattle({ createdAt: t0, votedAt: null })).toBe(false);
  });

  it('detects simulated text in any turn', () => {
    expect(containsSimulatedText({ responseA: 'ok', responseB: 'ok', turns: [{ responseA: '[MOCK] hi' }] })).toBe(true);
    expect(containsSimulatedText({ responseA: 'ok', responseB: 'ok', turns: null })).toBe(false);
  });
});

describe('getLeaderboard', () => {
  it('hides demo battles by default and reports how many were hidden', async () => {
    addBattle({ a: 1, b: 2, winner: 'A' });
    addBattle({ a: 2, b: 3, winner: 'A', seeded: true });
    addBattle({ a: 3, b: 1, winner: 'B', seeded: true });
    const { res, error } = await call();
    expect(error).toBeNull();
    const { models, meta } = res.body.data;
    expect(meta.countedVotes).toBe(1);
    expect(meta.hiddenDemoVotes).toBe(2);
    expect(models.find((m) => m.id === 3).rating).toBeNull();
    expect(models.find((m) => m.id === 3).totalBattles).toBe(0);
  });

  it('includes demo battles when asked, and says so', async () => {
    addBattle({ a: 1, b: 2, winner: 'A' });
    addBattle({ a: 2, b: 3, winner: 'A', seeded: true });
    const { res } = await call({ includeDemo: 'true' });
    expect(res.body.data.meta.countedVotes).toBe(2);
    expect(res.body.data.meta.demoVotesIncluded).toBe(1);
    expect(res.body.data.meta.hiddenDemoVotes).toBe(0);
  });

  it('never counts battles with simulated text, even with includeDemo', async () => {
    addBattle({ a: 1, b: 2, winner: 'A', text: '[MOCK] Response from alpha' });
    const { res } = await call({ includeDemo: 'true' });
    expect(res.body.data.meta.countedVotes).toBe(0);
    expect(res.body.data.meta.hiddenSimulatedVotes).toBe(1);
  });

  it('returns every model with the old fields, ranked by rating, unrated last', async () => {
    addBattle({ a: 2, b: 1, winner: 'A' });
    addBattle({ a: 2, b: 1, winner: 'A' });
    const { res } = await call();
    const { models } = res.body.data;
    expect(models.map((m) => m.id)).toEqual([2, 1, 3]);
    for (const m of models) {
      for (const k of ['id', 'name', 'provider', 'modelId', 'elo', 'wins', 'losses', 'ties', 'totalBattles']) {
        expect(m).toHaveProperty(k);
      }
    }
    expect(models[0].wins).toBe(2);
    expect(models[0].rating.ciLow).toBeLessThanOrEqual(models[0].rating.score);
  });

  it('hides retired models but still uses their votes, and attaches the LMArena name', async () => {
    db.models.push({ id: 4, name: 'Retired', provider: 'openrouter', modelId: 'retired' });
    addBattle({ a: 1, b: 4, winner: 'A' }); // real vote: Alpha beat a model that has since been retired
    const { res } = await call();
    const { models, meta } = res.body.data;
    expect(models.map((m) => m.modelId)).not.toContain('retired');
    expect(meta.retiredModelsHidden).toBe(1);
    expect(meta.countedVotes).toBe(1);
    const alpha = models.find((m) => m.modelId === 'alpha');
    expect(alpha.rating).not.toBeNull();
    expect(alpha.wins).toBe(1);
    expect(alpha.lmarena).toBe('Alpha-LM');
    expect(models.find((m) => m.modelId === 'beta').lmarena).toBeNull();
  });

  it('ranks only the current lineup, so a hidden retired model leaves no gap in the ranks', async () => {
    db.models.push({ id: 4, name: 'Retired', provider: 'openrouter', modelId: 'retired' });
    // The retired model is the strongest, but it is not listed: the visible ranks must be 1 and 2.
    for (let i = 0; i < 3; i++) addBattle({ a: 4, b: 1, winner: 'A' });
    addBattle({ a: 1, b: 2, winner: 'A' });
    const { res } = await call();
    const ranks = res.body.data.models.filter((m) => m.rating).map((m) => m.rating.rank).sort();
    expect(ranks).toEqual([1, 2]);
  });

  it('filters by category', async () => {
    addBattle({ a: 1, b: 2, winner: 'A', category: 'Coding' });
    addBattle({ a: 1, b: 2, winner: 'B', category: 'Math' });
    const { res } = await call({ category: 'Coding' });
    expect(res.body.data.meta.countedVotes).toBe(1);
    expect(res.body.data.meta.category).toBe('Coding');
  });

  it('rejects an unknown category with 400 instead of showing an empty board', async () => {
    const { error } = await call({ category: '<script>' });
    expect(error.statusCode).toBe(400);
  });

  it('rejects a repeated query parameter with 400 instead of a 500', async () => {
    const { error } = await call({ category: ['Math', 'Coding'] });
    expect(error.statusCode).toBe(400);
  });
});
