import { describe, it, expect, vi, afterEach } from 'vitest';
import { OpenAICompatibleProvider, MAX_OUTPUT_TOKENS } from '../src/services/providers/openAICompatibleProvider.js';
import { GeminiProvider } from '../src/services/providers/geminiProvider.js';
import { MockProvider } from '../src/services/providers/mockProvider.js';

// No test in this file touches the network: fetch is replaced with canned responses.
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const provider = () => new OpenAICompatibleProvider({ name: 'test', baseUrl: 'http://x', apiKey: () => 'k' });

const sseBody = (events) =>
  new ReadableStream({
    start(c) {
      const enc = new TextEncoder();
      for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
      c.enqueue(enc.encode('data: [DONE]\n\n'));
      c.close();
    },
  });

describe('OpenAICompatibleProvider', () => {
  it('returns content and caps max_tokens identically for every provider', async () => {
    const fetchMock = vi.fn(async () => Response.json({ choices: [{ message: { content: 'hello' }, finish_reason: 'stop' }] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await provider().generateResponse('m', 'hi', { max_tokens: 99999 })).toBe('hello');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.max_tokens).toBe(MAX_OUTPUT_TOKENS);
  });

  it('turns HTTP 429 into a typed rate_limit error with a retry hint', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'slow down' } }), { status: 429, headers: { 'retry-after': '9' } })));
    await expect(provider().generateResponse('m', 'hi')).rejects.toMatchObject({ kind: 'rate_limit', retryAfterMs: 9000 });
  });

  it('turns HTTP 401 into a non-retryable auth error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(provider().generateResponse('m', 'hi')).rejects.toMatchObject({ kind: 'auth', retryable: false });
  });

  it('turns a network failure into a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await expect(provider().generateResponse('m', 'hi')).rejects.toMatchObject({ kind: 'network' });
  });

  it('treats an empty completion as an error, not a valid answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ choices: [{ message: { content: '  ' } }] })));
    await expect(provider().generateResponse('m', 'hi')).rejects.toMatchObject({ kind: 'empty' });
  });

  it('streams content and hides <think> blocks', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(sseBody([
      { choices: [{ delta: { content: '<think>plan' } }] },
      { choices: [{ delta: { content: '</think>Hi ' } }] },
      { choices: [{ delta: { content: 'there' }, finish_reason: 'stop' }] },
    ]))));
    const chunks = [];
    const text = await provider().streamResponse('m', 'hi', (c) => chunks.push(c));
    expect(text).toBe('Hi there');
    expect(chunks.join('')).toBe('Hi there');
  });

  it('missing API key is a config error and makes no request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const p = new OpenAICompatibleProvider({ name: 'groq', baseUrl: 'http://x', apiKey: () => '' });
    await expect(p.generateResponse('m', 'hi')).rejects.toMatchObject({ kind: 'config' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('GeminiProvider', () => {
  it('sends the key in a header, not the URL', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'secret-key');
    const fetchMock = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await new GeminiProvider().generateResponse('gemini-x', 'hi')).toBe('ok');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain('secret-key');
    expect(init.headers['x-goog-api-key']).toBe('secret-key');
  });

  it('does not retry a 429 (that only burns more quota)', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'k');
    const body = { error: { message: 'quota', details: [{ retryDelay: '20s' }] } };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(new GeminiProvider().generateResponse('g', 'hi')).rejects.toMatchObject({ kind: 'rate_limit', retryAfterMs: 20000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('MockProvider', () => {
  const mock = new MockProvider({ latencyMs: 0 });

  it('is deterministic and clearly labelled', async () => {
    const a = await mock.generateResponse('groq/x', 'Explain recursion');
    const b = await mock.generateResponse('groq/x', 'Explain recursion');
    expect(a).toBe(b);
    expect(a.startsWith('[MOCK]')).toBe(true);
  });

  it.each([
    ['[mock:429]', 'rate_limit'],
    ['[mock:500]', 'overloaded'],
    ['[mock:timeout]', 'network'],
    ['[mock:auth]', 'auth'],
    ['[mock:empty]', 'empty'],
  ])('simulates %s', async (directive, kind) => {
    await expect(mock.generateResponse('m', `hello ${directive}`)).rejects.toMatchObject({ kind });
  });

  it('can target a failure at one model only', async () => {
    await expect(mock.generateResponse('groq/a', 'x [mock:429:groq/a]')).rejects.toMatchObject({ kind: 'rate_limit' });
    await expect(mock.generateResponse('groq/b', 'x [mock:429:groq/a]')).resolves.toContain('[MOCK]');
  });

  it('returns valid judge JSON when JSON is expected', async () => {
    const raw = await mock.generateResponse('j', 'compare', { expectJson: true });
    expect(['A', 'B', 'TIE']).toContain(JSON.parse(raw).verdict);
  });

  it('streams the same text it returns', async () => {
    const chunks = [];
    const text = await mock.streamResponse('m', 'hi', (c) => chunks.push(c));
    expect(chunks.join('')).toBe(text);
  });
});
