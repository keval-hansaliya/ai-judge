import { createHash } from 'crypto';
import { ProviderError } from './providerError.js';
import { toMessages } from './textUtils.js';

/**
 * Deterministic offline provider for tests and UI development. Never used in production
 * (env.js refuses AI_MODE=mock when NODE_ENV=production).
 *
 * Every response is clearly labelled "[MOCK]" so it can never be mistaken for a real model.
 *
 * Put a directive anywhere in the prompt to simulate failures:
 *   [mock:429]      rate limit (retryAfter 30s)
 *   [mock:500]      upstream overloaded
 *   [mock:timeout]  network timeout
 *   [mock:auth]     invalid API key
 *   [mock:empty]    empty response
 *   [mock:badjson]  judge receives unparseable JSON
 * Directives can target one model: [mock:429:groq/openai/gpt-oss-20b]
 *
 * Env: MOCK_LATENCY_MS (per-chunk delay when streaming, default 15)
 */
export class MockProvider {
  constructor({ latencyMs } = {}) {
    this.name = 'mock';
    this.fixedLatencyMs = latencyMs;
  }

  // Read at call time so MOCK_LATENCY_MS can be changed without a restart (and in tests).
  get latencyMs() {
    return this.fixedLatencyMs ?? Number(process.env.MOCK_LATENCY_MS ?? 15);
  }

  _lastUserText(promptOrMessages) {
    const msgs = toMessages(promptOrMessages);
    const all = msgs.map((m) => m.content).join('\n');
    const lastUser = [...msgs].reverse().find((m) => m.role === 'user')?.content || '';
    return { all, lastUser };
  }

  _failureFor(modelId, text) {
    const re = /\[mock:(429|500|timeout|auth|empty|badjson)(?::([^\]]+))?\]/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      if (!m[2] || modelId.includes(m[2]) || m[2].includes(modelId)) return m[1];
    }
    return null;
  }

  _throwIfFailure(modelId, failure) {
    const base = { provider: this.name, modelId };
    if (failure === '429') throw new ProviderError({ ...base, kind: 'rate_limit', upstreamStatus: 429, retryAfterMs: 30000, message: `mock (${modelId}) rate limit` });
    if (failure === '500') throw new ProviderError({ ...base, kind: 'overloaded', upstreamStatus: 500, message: `mock (${modelId}) overloaded` });
    if (failure === 'timeout') throw new ProviderError({ ...base, kind: 'network', message: `mock (${modelId}) timed out` });
    if (failure === 'auth') throw new ProviderError({ ...base, kind: 'auth', upstreamStatus: 401, message: `mock (${modelId}) invalid API key` });
    if (failure === 'empty') throw new ProviderError({ ...base, kind: 'empty', message: `mock (${modelId}) empty response` });
  }

  _hash(s) {
    return createHash('sha256').update(s).digest();
  }

  _judgeJson(all) {
    const h = this._hash(all);
    const score = (i) => 5 + (h[i] % 5); // 5..9
    const a = { accuracy: score(0), formatting: score(1), logic: score(2), conciseness: score(3) };
    const b = { accuracy: score(4), formatting: score(5), logic: score(6), conciseness: score(7) };
    const avg = (s) => Math.round(((s.accuracy + s.formatting + s.logic + s.conciseness) / 4) * 100) / 100;
    a.overallScore = avg(a);
    b.overallScore = avg(b);
    const verdict = a.overallScore > b.overallScore ? 'A' : b.overallScore > a.overallScore ? 'B' : 'TIE';
    return JSON.stringify({ modelA: a, modelB: b, verdict, reasoning: '[MOCK] Deterministic mock judgement.' });
  }

  _text(modelId, promptOrMessages, options) {
    const { all, lastUser } = this._lastUserText(promptOrMessages);
    const failure = this._failureFor(modelId, all);
    this._throwIfFailure(modelId, failure);

    if (options.expectJson) {
      return failure === 'badjson' ? 'Sure! Here is my verdict: A is better.' : this._judgeJson(all);
    }
    const preview = lastUser.length > 80 ? `${lastUser.slice(0, 80)}…` : lastUser;
    return `[MOCK] Response from ${modelId}\n\nYou asked: "${preview}"\n\n- This text was generated offline by MockProvider.\n- It is deterministic, costs no API quota, and is never counted in Elo.`;
  }

  async generateResponse(modelId, promptOrMessages, options = {}) {
    const text = this._text(modelId, promptOrMessages, options);
    if (options.includeMetadata) {
      return { text, latencyMs: 0, finishReason: 'stop', isTruncated: false, usage: null, hyperparameters: {} };
    }
    return text;
  }

  async streamResponse(modelId, promptOrMessages, onChunk, options = {}) {
    const text = this._text(modelId, promptOrMessages, options);
    const words = text.split(' ');
    for (let i = 0; i < words.length; i++) {
      if (options.signal?.aborted) {
        throw new ProviderError({ kind: 'network', provider: this.name, modelId, message: `mock (${modelId}) aborted` });
      }
      if (typeof onChunk === 'function') onChunk((i === 0 ? '' : ' ') + words[i]);
      if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    }
    if (options.includeMetadata) {
      return { text, latencyMs: 0, finishReason: 'stop', isTruncated: false, hyperparameters: {} };
    }
    return text;
  }
}
