import { describe, it, expect } from 'vitest';
import {
  ProviderError, kindFromStatus, parseDurationMs, parseRetryAfterMs,
  errorFromResponse, errorFromException, isRetryableProviderError,
} from '../src/services/providers/providerError.js';

describe('kindFromStatus', () => {
  it.each([
    [429, 'rate_limit'], [401, 'auth'], [403, 'auth'], [400, 'bad_request'],
    [404, 'bad_request'], [500, 'overloaded'], [503, 'overloaded'], [408, 'network'],
  ])('%i -> %s', (status, kind) => expect(kindFromStatus(status)).toBe(kind));
});

describe('retryability', () => {
  it('only retries transient failures', () => {
    const mk = (kind) => new ProviderError({ kind, provider: 'x', modelId: 'y', message: 'm' });
    expect(isRetryableProviderError(mk('rate_limit'))).toBe(true);
    expect(isRetryableProviderError(mk('network'))).toBe(true);
    expect(isRetryableProviderError(mk('auth'))).toBe(false);
    expect(isRetryableProviderError(mk('bad_request'))).toBe(false);
    expect(isRetryableProviderError(mk('config'))).toBe(false);
  });

  it('regression: a message containing "generate" is NOT treated as a rate limit', () => {
    // The old code did err.message.includes('rate'), which matched "failed to gene-RATE".
    const err = new ProviderError({ kind: 'auth', provider: 'groq', modelId: 'm', message: 'Groq failed to generate a response: invalid key' });
    expect(isRetryableProviderError(err)).toBe(false);
  });

  it('plain errors are never retried', () => {
    expect(isRetryableProviderError(new Error('rate limit'))).toBe(false);
  });
});

describe('retry hints', () => {
  it('parses Groq-style durations', () => {
    expect(parseDurationMs('7.66s')).toBe(7660);
    expect(parseDurationMs('2m59.5s')).toBe(179500);
    expect(parseDurationMs('120ms')).toBe(120);
    expect(parseDurationMs('nope')).toBeNull();
  });

  it('prefers the retry-after header', () => {
    expect(parseRetryAfterMs(new Headers({ 'retry-after': '12' }), {})).toBe(12000);
  });

  it('reads Gemini RetryInfo from the body', () => {
    const body = { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '31s' }] } };
    expect(parseRetryAfterMs(new Headers(), body)).toBe(31000);
  });
});

describe('errorFromResponse / errorFromException', () => {
  it('builds a typed rate-limit error from a 429 response', async () => {
    const res = new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), {
      status: 429, headers: { 'retry-after': '5' },
    });
    const err = await errorFromResponse('groq', 'gpt-oss-20b', res);
    expect(err.kind).toBe('rate_limit');
    expect(err.upstreamStatus).toBe(429);
    expect(err.retryAfterMs).toBe(5000);
    expect(err.statusCode).toBe(503);
  });

  it('classifies timeouts as network errors', () => {
    const e = new Error('The operation timed out');
    e.name = 'TimeoutError';
    const err = errorFromException('gemini', 'flash', e);
    expect(err.kind).toBe('network');
    expect(err.message).toMatch(/timed out/);
  });
});
