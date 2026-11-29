import { describe, it, expect, vi } from 'vitest';
import { runWithFallback, pickBattlePair } from '../src/services/fallback.service.js';
import { ProviderError } from '../src/services/providers/providerError.js';

const models = [1, 2, 3, 4].map((id) => ({ id, name: `m${id}`, provider: 'p', modelId: `m${id}` }));
const err = (kind, retryAfterMs) => new ProviderError({ kind, provider: 'p', modelId: 'x', message: kind, retryAfterMs });

describe('runWithFallback', () => {
  it('returns the primary result when it succeeds', async () => {
    const attempt = vi.fn(async (m) => `ok-${m.id}`);
    const r = await runWithFallback(models[0], models, attempt);
    expect(r).toEqual({ model: models[0], result: 'ok-1' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('switches model on a rate limit', async () => {
    const attempt = vi.fn(async (m) => { if (m.id === 1) throw err('rate_limit'); return `ok-${m.id}`; });
    const r = await runWithFallback(models[0], models, attempt);
    expect(r.model.id).not.toBe(1);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('does NOT switch on auth errors (they need fixing, not hiding)', async () => {
    const attempt = vi.fn(async () => { throw err('auth'); });
    await expect(runWithFallback(models[0], models, attempt)).rejects.toMatchObject({ kind: 'auth' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('never uses an excluded model (the other battle slot)', async () => {
    const used = [];
    const attempt = async (m) => { used.push(m.id); if (m.id !== 4) throw err('rate_limit'); return 'ok'; };
    const r = await runWithFallback(models[0], models, attempt, { getExcludedIds: () => [2, 3] });
    expect(r.model.id).toBe(4);
    expect(used).not.toContain(2);
    expect(used).not.toContain(3);
  });

  it('skips models that are cooling down', async () => {
    const attempt = vi.fn(async (m) => { if (m.id === 1) throw err('rate_limit'); return 'ok'; });
    const r = await runWithFallback(models[0], models, attempt, { msUntilAvailable: (m) => (m.id === 2 || m.id === 3 ? 5000 : 0) });
    expect(r.model.id).toBe(4);
  });

  it('skips a primary that is already cooling down', async () => {
    const attempt = vi.fn(async (m) => `ok-${m.id}`);
    const r = await runWithFallback(models[0], models, attempt, { msUntilAvailable: (m) => (m.id === 1 ? 5000 : 0), ordered: true });
    expect(r.model.id).toBe(2);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('throws an honest "all busy" error instead of fake text when everything fails', async () => {
    const attempt = async () => { throw err('rate_limit', 30000); };
    await expect(runWithFallback(models[0], models, attempt)).rejects.toMatchObject({ kind: 'rate_limit', statusCode: 503 });
  });

  it('respects canRetry (e.g. text already streamed)', async () => {
    const attempt = vi.fn(async () => { throw err('network'); });
    await expect(runWithFallback(models[0], models, attempt, { canRetry: () => false })).rejects.toMatchObject({ kind: 'network' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('caps attempts to protect quota', async () => {
    const attempt = vi.fn(async () => { throw err('overloaded'); });
    await expect(runWithFallback(models[0], models, attempt, { maxAttempts: 2 })).rejects.toBeInstanceOf(ProviderError);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('keeps pool order when ordered=true', async () => {
    const used = [];
    const attempt = async (m) => { used.push(m.id); throw err('rate_limit'); };
    await runWithFallback(models[0], models, attempt, { ordered: true }).catch(() => {});
    expect(used).toEqual([1, 2, 3, 4]);
  });
});

describe('pickBattlePair', () => {
  it('returns two distinct available models', () => {
    const [a, b] = pickBattlePair(models, () => 0);
    expect(a.id).not.toBe(b.id);
  });

  it('avoids cooling models', () => {
    const [a, b] = pickBattlePair(models, (m) => (m.id <= 2 ? 1000 : 0));
    expect([a.id, b.id].sort()).toEqual([3, 4]);
  });

  it('reports when the next pair will be free', () => {
    let caught;
    try {
      pickBattlePair(models, (m) => m.id * 10000);
    } catch (e) {
      caught = e;
    }
    expect(caught.kind).toBe('rate_limit');
    expect(caught.retryAfterMs).toBe(20000); // the second model frees up at 20s
  });
});
