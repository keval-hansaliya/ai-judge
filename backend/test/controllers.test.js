import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// In-memory stand-in for Prisma so controller logic is tested without any database.
const db = vi.hoisted(() => ({ models: [], battles: [], nextId: 1 }));

vi.mock('../src/config/db.js', () => {
  const matches = (b, where = {}) => Object.entries(where).every(([k, v]) => b[k] === v);
  const withModels = (b, include) =>
    b && include ? { ...b, modelA: db.models.find((m) => m.id === b.modelAId), modelB: db.models.find((m) => m.id === b.modelBId) } : b;
  const prisma = {
    model: {
      findMany: vi.fn(async () => db.models),
      update: vi.fn(async ({ where, data }) => Object.assign(db.models.find((m) => m.id === where.id), data)),
    },
    battle: {
      findFirst: vi.fn(async ({ where, include }) => withModels(db.battles.find((b) => matches(b, where)), include)),
      findUnique: vi.fn(async ({ where, include }) => withModels(db.battles.find((b) => b.id === where.id), include)),
      create: vi.fn(async ({ data }) => { const b = { id: db.nextId++, winner: null, ...data }; db.battles.push(b); return b; }),
      update: vi.fn(async ({ where, data }) => Object.assign(db.battles.find((b) => b.id === where.id), data)),
      delete: vi.fn(async ({ where }) => { db.battles = db.battles.filter((b) => b.id !== where.id); }),
    },
    $transaction: vi.fn(async (fn) => fn({
      $queryRaw: async (strings, ...values) => {
        const sql = strings.join('?');
        if (sql.includes('"Battle"')) return db.battles.filter((b) => b.id === values[0]);
        return db.models.filter((m) => values.includes(m.id));
      },
      model: prisma.model,
      battle: prisma.battle,
    })),
  };
  return { prisma, pool: {} };
});

const { streamBattle, voteBattle, deleteBattle, streamTurn } = await import('../src/controllers/battle.controller.js');
const { judgeEvaluation } = await import('../src/controllers/evaluation.controller.js');
const { quotaTracker } = await import('../src/services/quotaTracker.js');
const { prisma } = await import('../src/config/db.js');

function fakeRes() {
  const res = {
    statusCode: 200, body: null, written: '', ended: false, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    flushHeaders() {},
    writableEnded: false,
    destroyed: false,
    listeners: {},
    on(ev, fn) { (this.listeners[ev] ||= []).push(fn); return this; },
    writesAfterEnd: 0,
    write(s) {
      // Real Node responses emit ERR_STREAM_WRITE_AFTER_END here: count it so tests can assert on it.
      if (this.writableEnded) { this.writesAfterEnd++; return false; }
      this.written += s;
      return true;
    },
    end() { this.ended = true; this.writableEnded = true; },
  };
  return res;
}

/** Runs an asyncHandler-wrapped controller and resolves with { res, error }. */
function call(handler, req) {
  const res = fakeRes();
  return new Promise((resolve) => {
    handler(req, res, (error) => resolve({ res, error }));
    const t = setInterval(() => {
      if (res.ended || res.body) { clearInterval(t); resolve({ res, error: null }); }
    }, 5);
  });
}

const sseEvents = (text) =>
  text.trim().split('\n\n').filter(Boolean).map((block) => {
    const [ev, data] = block.split('\n');
    return { event: ev.slice(7), data: JSON.parse(data.slice(6)) };
  });

const alice = { id: 1, email: 'alice@x.com' };
const bob = { id: 2, email: 'bob@x.com' };

beforeEach(() => {
  quotaTracker.reset();
  db.nextId = 1;
  db.battles = [];
  db.models = [1, 2, 3].map((id) => ({ id, name: `Model ${id}`, provider: 'groq', modelId: `m${id}`, elo: 1000, wins: 0, losses: 0, ties: 0, totalBattles: 0 }));
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllEnvs());

describe('streamBattle (AI_MODE=mock)', () => {
  it('streams two distinct models and saves the battle', async () => {
    const { res } = await call(streamBattle, { body: { prompt: 'Hello', category: 'General' }, user: alice });
    const events = sseEvents(res.written);
    expect(events[0].event).toBe('init');
    expect(events.at(-1).event).toBe('done');
    // Each side reports when it has finished, before 'done', with timing only (no model identity).
    const ends = events.filter((e) => e.event === 'end_a' || e.event === 'end_b');
    expect(ends.map((e) => e.event).sort()).toEqual(['end_a', 'end_b']);
    for (const e of ends) expect(Object.keys(e.data)).toEqual(['ms']);
    expect(db.battles).toHaveLength(1);
    expect(db.battles[0].modelAId).not.toBe(db.battles[0].modelBId);
    expect(db.battles[0].responseA).toContain('[MOCK]');
  });

  it('sends an honest error event (no fake text) when every model is rate-limited', async () => {
    const { res } = await call(streamBattle, { body: { prompt: 'Hi [mock:429]' }, user: alice });
    const events = sseEvents(res.written);
    const err = events.find((e) => e.event === 'error');
    expect(err.data.kind).toBe('rate_limit');
    expect(err.data.retryAfterSeconds).toBeGreaterThan(0);
    expect(events.some((e) => e.event.startsWith('chunk'))).toBe(false);
    expect(db.battles).toHaveLength(0);
  });

  it('when one slot runs out of models, the other slot is cancelled and never writes after end', async () => {
    vi.stubEnv('MOCK_LATENCY_MS', '5'); // the healthy slot is still streaming when the other fails
    db.models = db.models.slice(0, 2); // only two models: no fallback possible
    const { res } = await call(streamBattle, { body: { prompt: 'Hi [mock:429:groq/m1]' }, user: alice });
    // Give the surviving slot time to try writing after the response ended.
    await new Promise((r) => setTimeout(r, 300));
    const events = sseEvents(res.written);
    expect(res.writesAfterEnd).toBe(0);
    expect(events.at(-1).event).toBe('error');
    expect(events.at(-1).data.message).not.toMatch(/m1|m2|groq/); // no model names leak in a blind battle
    expect(db.battles).toHaveLength(0);
  });

  it('rejects an invalid category and oversized max_tokens', async () => {
    const r1 = await call(streamBattle, { body: { prompt: 'x', category: 'Hacking' }, user: alice });
    expect(r1.error.statusCode).toBe(400);
    const r2 = await call(streamBattle, { body: { prompt: 'x', options: { max_tokens: 100000 } }, user: alice });
    expect(r2.error.statusCode).toBe(400);
  });

  it('rejects unknown playground models instead of silently swapping them', async () => {
    const { error } = await call(streamBattle, { body: { prompt: 'x', modelAId: 'm1', modelBId: 'does-not-exist' }, user: alice });
    expect(error.statusCode).toBe(400);
  });
});

describe('ownership', () => {
  beforeEach(() => {
    db.battles.push({ id: 50, userId: alice.id, prompt: 'p', category: 'General', modelAId: 1, modelBId: 2, responseA: 'a', responseB: 'b', turns: null, winner: null });
  });

  it('another user cannot vote on my battle', async () => {
    vi.stubEnv('AI_MODE', 'live');
    const { error } = await call(voteBattle, { params: { id: '50' }, body: { winner: 'A' }, user: bob });
    expect(error.statusCode).toBe(404);
    expect(prisma.model.update).not.toHaveBeenCalled();
  });

  it('another user cannot add turns to my battle', async () => {
    const { error } = await call(streamTurn, { params: { id: '50' }, body: { prompt: 'more' }, user: bob });
    expect(error.statusCode).toBe(404);
  });

  it('another user cannot judge my battle', async () => {
    const { error } = await call(judgeEvaluation, { body: { battleId: 50 }, user: bob });
    expect(error.statusCode).toBe(404);
  });

  it('judge refuses raw text (no free LLM proxy)', async () => {
    const { error } = await call(judgeEvaluation, { body: { prompt: 'p', responseA: 'a', responseB: 'b' }, user: alice });
    expect(error.statusCode).toBe(400);
  });

  it('live mode: the judge is refused before the human has voted, so it cannot sway the vote', async () => {
    vi.stubEnv('AI_MODE', 'live');
    const { error } = await call(judgeEvaluation, { body: { battleId: 50 }, user: alice });
    expect(error.statusCode).toBe(409);
  });

  it('mock mode: the judge works before a vote (votes there are previews that never set a winner)', async () => {
    const { res, error } = await call(judgeEvaluation, { body: { battleId: 50 }, user: alice });
    expect(error).toBeNull();
    expect(res.statusCode).toBe(200);
  });
});

describe('voting', () => {
  beforeEach(() => {
    db.battles.push({ id: 60, userId: alice.id, prompt: 'p', category: 'General', modelAId: 1, modelBId: 2, responseA: 'real a', responseB: 'real b', turns: null, winner: null });
    db.battles.push({ id: 61, userId: alice.id, prompt: 'p', category: 'General', modelAId: 1, modelBId: 2, responseA: 'x *(Completion generated by Model 1)*', responseB: 'b', turns: null, winner: null });
  });

  it('in mock mode a vote is only a preview and never touches Elo', async () => {
    const { res } = await call(voteBattle, { params: { id: '60' }, body: { winner: 'A' }, user: alice });
    expect(res.body.data.dryRun).toBe(true);
    expect(res.body.data.modelA.newElo).toBe(1016);
    expect(prisma.model.update).not.toHaveBeenCalled();
    expect(db.battles.find((b) => b.id === 60).winner).toBeNull();
  });

  it('in live mode the owner vote updates Elo', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('GROQ_API_KEY', 'x');
    const { res } = await call(voteBattle, { params: { id: '60' }, body: { winner: 'B' }, user: alice });
    expect(res.body.data.modelB.newElo).toBe(1016);
    expect(db.models.find((m) => m.id === 2).elo).toBe(1016);
  });

  it('the vote reveals each model (id, provider) so the client can show who wrote what', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('GROQ_API_KEY', 'x');
    const { res } = await call(voteBattle, { params: { id: '60' }, body: { winner: 'A' }, user: alice });
    const { modelA, modelB } = res.body.data;
    for (const m of [modelA, modelB]) {
      expect(m).toEqual(expect.objectContaining({ name: expect.any(String), modelId: expect.any(String), provider: expect.any(String) }));
      expect(m).toHaveProperty('lmarena');
    }
  });

  it('battles containing old simulated text can never be counted', async () => {
    vi.stubEnv('AI_MODE', 'live');
    const { error } = await call(voteBattle, { params: { id: '61' }, body: { winner: 'A' }, user: alice });
    expect(error.statusCode).toBe(409);
    expect(prisma.model.update).not.toHaveBeenCalled();
  });

  it('voted battles cannot be deleted', async () => {
    db.battles.find((b) => b.id === 60).winner = 'A';
    const { error } = await call(deleteBattle, { params: { id: '60' }, user: alice });
    expect(error.statusCode).toBe(409);
  });
});
