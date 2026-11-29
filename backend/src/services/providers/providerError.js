import { ApiError } from '../../utils/ApiError.js';

/**
 * Typed error thrown by every AI provider.
 *
 * `kind` is the only thing callers should branch on — never the message text.
 *   rate_limit  – 429 / quota exhausted (retryable on another model, provider should cool down)
 *   overloaded  – 5xx from upstream (retryable on another model)
 *   network     – fetch failed / timed out (retryable on another model)
 *   auth        – 401/403, bad or missing key (NOT retryable — fix config)
 *   bad_request – 400/404/422, e.g. unknown model id or invalid params (NOT retryable)
 *   empty       – model returned no text (retryable on another model)
 *   config      – provider not configured locally (NOT retryable)
 */
export const RETRYABLE_KINDS = new Set(['rate_limit', 'overloaded', 'network', 'empty']);

const CLIENT_STATUS = {
  rate_limit: 503,
  overloaded: 503,
  network: 504,
  empty: 502,
  auth: 502,
  bad_request: 502,
  config: 500,
};

export class ProviderError extends ApiError {
  constructor({ kind, provider, modelId, message, upstreamStatus = null, retryAfterMs = null }) {
    super(CLIENT_STATUS[kind] ?? 502, message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.provider = provider;
    this.modelId = modelId;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterMs = retryAfterMs;
  }

  get retryable() {
    return RETRYABLE_KINDS.has(this.kind);
  }
}

export const isRetryableProviderError = (err) =>
  err instanceof ProviderError && err.retryable;

/** Maps an HTTP status code to an error kind. */
export function kindFromStatus(status) {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status === 408) return 'network';
  if (status >= 500) return 'overloaded';
  return 'bad_request';
}

/**
 * Parses retry hints: the standard `retry-after` header (seconds or HTTP date),
 * Groq's `x-ratelimit-reset-*` headers ("2m59.56s", "7.66s", "120ms"),
 * and Gemini's RetryInfo detail (`"retryDelay": "31s"`).
 */
export function parseRetryAfterMs(headers, body) {
  const get = (name) => (headers && typeof headers.get === 'function' ? headers.get(name) : headers?.[name]);

  const retryAfter = get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (!Number.isNaN(secs)) return Math.max(0, secs * 1000);
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  }

  for (const h of ['x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens']) {
    const ms = parseDurationMs(get(h));
    if (ms !== null) return ms;
  }

  const details = body?.error?.details;
  if (Array.isArray(details)) {
    for (const d of details) {
      const ms = parseDurationMs(d?.retryDelay);
      if (ms !== null) return ms;
    }
  }
  return null;
}

/** Parses "1h2m3.5s", "31s", "120ms" style durations. Returns null if unparseable. */
export function parseDurationMs(value) {
  if (!value || typeof value !== 'string') return null;
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let total = 0;
  let matched = false;
  let m;
  while ((m = re.exec(value)) !== null) {
    matched = true;
    const n = parseFloat(m[1]);
    total += m[2] === 'h' ? n * 3600000 : m[2] === 'm' ? n * 60000 : m[2] === 's' ? n * 1000 : n;
  }
  return matched ? Math.round(total) : null;
}

/** Builds a ProviderError from a non-OK fetch Response. */
export async function errorFromResponse(provider, modelId, response) {
  const body = await response.json().catch(() => ({}));
  const upstreamMsg = body?.error?.message || `HTTP ${response.status}`;
  const kind = kindFromStatus(response.status);
  return new ProviderError({
    kind,
    provider,
    modelId,
    upstreamStatus: response.status,
    retryAfterMs: kind === 'rate_limit' ? parseRetryAfterMs(response.headers, body) : null,
    message: `${provider} (${modelId}) ${kind.replace('_', ' ')}: ${upstreamMsg}`,
  });
}

/** Wraps an unexpected exception (network failure, abort, parse error) as a ProviderError. */
export function errorFromException(provider, modelId, err) {
  if (err instanceof ProviderError) return err;
  const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
  return new ProviderError({
    kind: 'network',
    provider,
    modelId,
    message: `${provider} (${modelId}) ${isTimeout ? 'timed out' : 'network error'}: ${err?.message || err}`,
  });
}

const PUBLIC_MESSAGES = {
  rate_limit: 'The model is rate-limited right now. Please try again shortly.',
  overloaded: 'The model provider is overloaded right now. Please try again shortly.',
  network: 'The model did not respond in time. Please try again.',
  empty: 'The model returned an empty response. Please try again.',
  auth: 'A model provider rejected our credentials. The server needs attention.',
  bad_request: 'A model provider rejected the request. The server needs attention.',
  config: 'This model provider is not configured on the server.',
};

/**
 * Message that is safe to show users. Raw provider messages name the model (which would
 * break blind battles) and can include upstream account details, so they stay in server logs.
 * Errors raised by the arena itself (provider "arena") are already generic.
 */
export function publicMessage(err) {
  if (!(err instanceof ProviderError)) return err?.message || 'Something went wrong';
  if (err.provider === 'arena') return err.message;
  return PUBLIC_MESSAGES[err.kind] || 'The model request failed.';
}

/** True when the failure was caused by our own AbortController (client left / battle cancelled). */
export const isAbort = (signal) => !!signal?.aborted;
