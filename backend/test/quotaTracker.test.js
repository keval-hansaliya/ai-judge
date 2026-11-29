import { describe, it, expect } from 'vitest';
import { createQuotaTracker } from '../src/services/quotaTracker.js';

describe('quotaTracker', () => {
  it('cools a model down until retryAfter elapses', () => {
    let now = 0;
    const q = createQuotaTracker(() => now);
    q.markRateLimited('groq', 'a', 10000);
    expect(q.isAvailable('groq', 'a')).toBe(false);
    expect(q.isAvailable('groq', 'b')).toBe(true);
    now = 10001;
    expect(q.isAvailable('groq', 'a')).toBe(true);
  });

  it('provider scope cools every model of that provider', () => {
    const q = createQuotaTracker(() => 0);
    q.markRateLimited('openrouter', 'x', 60000, 'provider');
    expect(q.isAvailable('openrouter', 'anything')).toBe(false);
    expect(q.isAvailable('groq', 'x')).toBe(true);
  });

  it('uses a default cooldown and never shortens an existing one', () => {
    const q = createQuotaTracker(() => 0);
    q.markRateLimited('g', 'm', 120000);
    q.markRateLimited('g', 'm', 1000);
    expect(q.msUntilAvailable('g', 'm')).toBe(120000);
    q.markRateLimited('g', 'n', null);
    expect(q.msUntilAvailable('g', 'n')).toBe(60000);
  });

  it('snapshot lists only active cooldowns, in seconds', () => {
    let now = 0;
    const q = createQuotaTracker(() => now);
    q.markRateLimited('g', 'm', 5000);
    expect(q.snapshot()).toEqual({ 'g:m': 5 });
    now = 6000;
    expect(q.snapshot()).toEqual({});
  });
});
