import { createHash } from 'crypto';
import { OpenRouterProvider } from './providers/openRouterProvider.js';
import { GroqProvider } from './providers/groqProvider.js';
import { GeminiProvider } from './providers/geminiProvider.js';
import { OllamaProvider } from './providers/ollamaProvider.js';
import { MockProvider } from './providers/mockProvider.js';
import { ProviderError } from './providers/providerError.js';
import { toMessages } from './providers/textUtils.js';
import { quotaTracker } from './quotaTracker.js';
import { responseCache } from './responseCache.js';
import { ApiError } from '../utils/ApiError.js';
import { getAiMode, getCacheMode, getOllamaModels } from '../config/aiMode.js';

const providers = {
  groq: new GroqProvider(),
  gemini: new GeminiProvider(),
  google: null, // alias, resolved below
  openrouter: new OpenRouterProvider(),
  ollama: new OllamaProvider(),
  mock: new MockProvider(),
};
providers.google = providers.gemini;

export const SUPPORTED_PROVIDERS = ['groq', 'gemini', 'openrouter', 'ollama', 'mock'];

/**
 * Picks the provider that actually serves a request, depending on AI_MODE.
 * In ollama mode each arena model maps to one local model (stable, hash-based),
 * so two different arena models usually get two different local models.
 */
export function resolveTarget(providerName, modelId) {
  const normalized = (providerName || '').toLowerCase().trim();
  const mode = getAiMode();

  if (mode === 'mock') return { provider: providers.mock, name: 'mock', modelId: `${normalized}/${modelId}` };

  if (mode === 'ollama' && normalized !== 'ollama') {
    const local = getOllamaModels();
    const idx = createHash('sha256').update(`${normalized}/${modelId}`).digest()[0] % local.length;
    return { provider: providers.ollama, name: 'ollama', modelId: local[idx] };
  }

  const provider = providers[normalized];
  if (!provider) {
    throw new ApiError(400, `Unsupported AI provider: ${providerName}. Supported: ${SUPPORTED_PROVIDERS.join(', ')}.`);
  }
  return { provider, name: normalized === 'google' ? 'gemini' : normalized, modelId };
}

/** True if this model is not currently cooling down after a rate limit. */
export function isModelAvailable(providerName, modelId) {
  return quotaTracker.isAvailable((providerName || '').toLowerCase(), modelId);
}

export function msUntilModelAvailable(providerName, modelId) {
  return quotaTracker.msUntilAvailable((providerName || '').toLowerCase(), modelId);
}

function recordFailure(providerName, modelId, err) {
  if (err instanceof ProviderError && err.kind === 'rate_limit') {
    // OpenRouter free models share one daily cap per account: cool the whole provider.
    const daily = /per[- ]day|daily/i.test(err.message);
    quotaTracker.markRateLimited(providerName, modelId, err.retryAfterMs ?? (daily ? 60 * 60 * 1000 : null), daily ? 'provider' : 'model');
  }
}

function cacheLookup(target, promptOrMessages, options) {
  const mode = getCacheMode();
  if (mode === 'off') return { mode };
  const key = responseCache.keyFor({ provider: target.name, modelId: target.modelId, messages: toMessages(promptOrMessages), options });
  const hit = responseCache.get(key);
  if (!hit && mode === 'readonly') {
    throw new ProviderError({
      kind: 'config',
      provider: target.name,
      modelId: target.modelId,
      message: `AI_CACHE=readonly and no recorded response exists for this ${target.name}/${target.modelId} request. Record it first with AI_CACHE=readwrite.`,
    });
  }
  return { mode, key, hit };
}

function withMetadata(text, options) {
  return options.includeMetadata
    ? { text, latencyMs: 0, finishReason: 'stop', isTruncated: false, usage: null, cached: true, hyperparameters: {} }
    : text;
}

/**
 * Non-streaming generation. Throws ProviderError on failure (never returns fake text).
 */
export const generateResponse = async (providerName, modelId, promptOrMessages, options = {}) => {
  const target = resolveTarget(providerName, modelId);
  const cache = cacheLookup(target, promptOrMessages, options);
  if (cache.hit) return withMetadata(cache.hit.text, options);

  try {
    const result = await target.provider.generateResponse(target.modelId, promptOrMessages, options);
    if (cache.mode === 'readwrite') {
      responseCache.set(cache.key, { provider: target.name, modelId: target.modelId, text: typeof result === 'object' ? result.text : result });
    }
    return result;
  } catch (err) {
    recordFailure((providerName || '').toLowerCase(), modelId, err);
    throw err;
  }
};

/**
 * Streaming generation. Calls onChunk for each visible text chunk.
 */
export const streamResponse = async (providerName, modelId, promptOrMessages, onChunk, options = {}) => {
  const target = resolveTarget(providerName, modelId);
  const cache = cacheLookup(target, promptOrMessages, options);
  if (cache.hit) {
    // Replay in word-sized chunks so the UI still "streams".
    const words = cache.hit.text.split(/(?<= )/);
    for (const w of words) onChunk?.(w);
    return withMetadata(cache.hit.text, options);
  }

  try {
    const result = await target.provider.streamResponse(target.modelId, promptOrMessages, onChunk, options);
    if (cache.mode === 'readwrite') {
      responseCache.set(cache.key, { provider: target.name, modelId: target.modelId, text: typeof result === 'object' ? result.text : result });
    }
    return result;
  } catch (err) {
    recordFailure((providerName || '').toLowerCase(), modelId, err);
    throw err;
  }
};

export const getQuotaSnapshot = () => quotaTracker.snapshot();
