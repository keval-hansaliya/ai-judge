/**
 * Remembers which models are rate-limited and until when, so we stop sending requests
 * that are guaranteed to fail (each one of those also eats free-tier quota).
 *
 * In-memory only: a restart forgets cooldowns, which is fine — the next 429 re-learns them.
 */
const DEFAULT_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function createQuotaTracker(now = () => Date.now()) {
  const coolUntil = new Map(); // key -> timestamp

  const modelKey = (provider, modelId) => `${provider}:${modelId}`;
  const providerKey = (provider) => `${provider}:*`;

  return {
    /** Record a rate limit. `scope: 'provider'` cools every model of that provider (daily caps). */
    markRateLimited(provider, modelId, retryAfterMs, scope = 'model') {
      const ms = Math.min(Math.max(retryAfterMs ?? DEFAULT_COOLDOWN_MS, 1000), MAX_COOLDOWN_MS);
      const key = scope === 'provider' ? providerKey(provider) : modelKey(provider, modelId);
      const until = now() + ms;
      if ((coolUntil.get(key) ?? 0) < until) coolUntil.set(key, until);
    },

    /** Milliseconds until this model may be called again (0 = available now). */
    msUntilAvailable(provider, modelId) {
      const t = now();
      const until = Math.max(coolUntil.get(modelKey(provider, modelId)) ?? 0, coolUntil.get(providerKey(provider)) ?? 0);
      return Math.max(0, until - t);
    },

    isAvailable(provider, modelId) {
      return this.msUntilAvailable(provider, modelId) === 0;
    },

    /** Snapshot for the health endpoint / UI status. */
    snapshot() {
      const t = now();
      const out = {};
      for (const [key, until] of coolUntil) {
        if (until > t) out[key] = Math.ceil((until - t) / 1000);
      }
      return out;
    },

    reset() {
      coolUntil.clear();
    },
  };
}

export const quotaTracker = createQuotaTracker();
