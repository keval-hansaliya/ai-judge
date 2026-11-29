import { ProviderError, isRetryableProviderError } from './providers/providerError.js';

export function shuffleArray(array, random = Math.random) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Error returned when no model can serve the request right now. Never replaced by fake text. */
export function allModelsBusyError(retryAfterMs) {
  const secs = retryAfterMs ? Math.max(1, Math.ceil(retryAfterMs / 1000)) : null;
  return new ProviderError({
    kind: 'rate_limit',
    provider: 'arena',
    modelId: '*',
    retryAfterMs: retryAfterMs ?? null,
    message: secs
      ? `All models are rate-limited right now. Please try again in about ${secs}s.`
      : 'All models are rate-limited or unavailable right now. Please try again shortly.',
  });
}

/**
 * Picks two distinct models for a blind battle, preferring models that are not cooling down.
 * `msUntilAvailable(model)` returns 0 when the model can be called now.
 */
export function pickBattlePair(models, msUntilAvailable, random = Math.random) {
  if (models.length < 2) throw new ProviderError({ kind: 'config', provider: 'arena', modelId: '*', message: 'Not enough models seeded in the database to run a battle.' });
  const available = shuffleArray(models.filter((m) => msUntilAvailable(m) === 0), random);
  if (available.length < 2) {
    const waits = models.map(msUntilAvailable).filter((ms) => ms > 0).sort((a, b) => a - b);
    // Need two free models: the second-shortest wait tells us when that happens.
    throw allModelsBusyError(waits[Math.max(0, 1 - available.length)] ?? null);
  }
  return [available[0], available[1]];
}

/**
 * Tries `primary`, then other models from `pool`, until one succeeds.
 *
 * Only retryable provider errors (rate limit, overload, network, empty) move on to the next
 * model. Auth/config/bad-request errors are thrown immediately so they get noticed and fixed.
 *
 * options:
 *   getExcludedIds()   ids that must not be used (e.g. the other battle slot's model)
 *   msUntilAvailable   (model) => ms; models still cooling down are skipped
 *   canRetry(err)      extra veto, e.g. "no chunks were streamed yet"
 *   onSwitch(from, to, err)
 *   maxAttempts        default 4 — each attempt may cost quota
 *   ordered            true = try backups in pool order instead of shuffled
 */
export async function runWithFallback(primary, pool, attempt, options = {}) {
  const {
    getExcludedIds = () => [],
    msUntilAvailable = () => 0,
    canRetry = () => true,
    onSwitch = () => {},
    maxAttempts = 4,
    random = Math.random,
    ordered = false,
  } = options;

  const tried = new Set();
  const others = pool.filter((m) => m.id !== primary.id);
  const backups = ordered ? others : shuffleArray(others, random);
  // Don't spend a request on a primary we already know is rate-limited.
  let current = msUntilAvailable(primary) === 0
    ? primary
    : backups.find((m) => msUntilAvailable(m) === 0 && !getExcludedIds().includes(m.id)) ?? null;
  let lastError = null;

  for (let i = 0; i < maxAttempts && current; i++) {
    tried.add(current.id);
    try {
      const result = await attempt(current);
      return { model: current, result };
    } catch (err) {
      lastError = err;
      if (!isRetryableProviderError(err) || !canRetry(err)) throw err;

      const excluded = new Set(getExcludedIds());
      const next = backups.find((m) => !tried.has(m.id) && !excluded.has(m.id) && msUntilAvailable(m) === 0);
      if (!next) break;
      onSwitch(current, next, err);
      current = next;
    }
  }

  const waits = pool.map(msUntilAvailable).filter((ms) => ms > 0);
  const err = allModelsBusyError(waits.length ? Math.min(...waits) : lastError?.retryAfterMs ?? null);
  err.cause = lastError;
  throw err;
}
