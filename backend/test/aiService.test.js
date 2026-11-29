import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

// AI_CACHE_DIR is read when responseCache.js is imported, so set it before importing.
const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-judge-cache-'));
process.env.AI_CACHE_DIR = cacheDir;

const { generateResponse, streamResponse, resolveTarget, isModelAvailable } = await import('../src/services/ai.service.js');
const { evaluateBattle } = await import('../src/services/judge.service.js');
const { quotaTracker } = await import('../src/services/quotaTracker.js');

beforeEach(() => quotaTracker.reset());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('AI_MODE routing', () => {
  it('mock mode never calls the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const text = await generateResponse('groq', 'openai/gpt-oss-20b', 'hi');
    expect(text).toContain('[MOCK]');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ollama mode maps every cloud model to a local model', () => {
    vi.stubEnv('AI_MODE', 'ollama');
    vi.stubEnv('OLLAMA_MODELS', 'qwen3:1.7b,llama3.2:3b');
    const t = resolveTarget('gemini', 'gemini-3.5-flash-lite');
    expect(t.name).toBe('ollama');
    expect(['qwen3:1.7b', 'llama3.2:3b']).toContain(t.modelId);
    // Stable mapping: same arena model always gets the same local model.
    expect(resolveTarget('gemini', 'gemini-3.5-flash-lite').modelId).toBe(t.modelId);
  });

  it('live mode rejects unknown providers', () => {
    vi.stubEnv('AI_MODE', 'live');
    expect(() => resolveTarget('nope', 'x')).toThrow(/Unsupported AI provider/);
  });
});

describe('quota tracking', () => {
  it('a rate-limited call puts that model on cooldown', async () => {
    await expect(generateResponse('groq', 'model-x', 'hi [mock:429]')).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(isModelAvailable('groq', 'model-x')).toBe(false);
    expect(isModelAvailable('groq', 'model-y')).toBe(true);
  });

  it('auth errors do not cause a cooldown', async () => {
    await expect(generateResponse('groq', 'model-z', 'hi [mock:auth]')).rejects.toMatchObject({ kind: 'auth' });
    expect(isModelAvailable('groq', 'model-z')).toBe(true);
  });
});

describe('record & replay cache', () => {
  it('readwrite records a response and readonly replays it', async () => {
    vi.stubEnv('AI_CACHE', 'readwrite');
    const first = await generateResponse('groq', 'cache-model', 'cache me');
    expect(fs.readdirSync(cacheDir).length).toBeGreaterThan(0);

    vi.stubEnv('AI_CACHE', 'readonly');
    expect(await generateResponse('groq', 'cache-model', 'cache me')).toBe(first);

    const chunks = [];
    await streamResponse('groq', 'cache-model', 'cache me', (c) => chunks.push(c));
    expect(chunks.join('')).toBe(first);
  });

  it('readonly fails loudly for a request that was never recorded', async () => {
    vi.stubEnv('AI_CACHE', 'readonly');
    await expect(generateResponse('groq', 'cache-model', 'never recorded')).rejects.toMatchObject({ kind: 'config' });
  });
});

describe('evaluateBattle (judge)', () => {
  it('returns a validated verdict', async () => {
    const r = await evaluateBattle('What is 2+2?', 'Four.', 'It is 4.');
    expect(['A', 'B', 'TIE']).toContain(r.verdict);
    expect(r.modelA.overallScore).toBeGreaterThanOrEqual(1);
    expect(r.judgeModel).toBeTruthy();
  });

  it('caches the verdict so the same battle never costs quota twice', async () => {
    await evaluateBattle('cache prompt', 'a', 'b');
    const again = await evaluateBattle('cache prompt', 'a', 'b');
    expect(again.cached).toBe(true);
  });

  it('reports "unavailable" (503) instead of inventing a score', async () => {
    await expect(evaluateBattle('p [mock:429]', 'a', 'b')).rejects.toMatchObject({ statusCode: 503 });
  });

  it('rejects unparseable judge output instead of guessing', async () => {
    await expect(evaluateBattle('p [mock:badjson]', 'a', 'b')).rejects.toMatchObject({ statusCode: 503 });
  });
});
