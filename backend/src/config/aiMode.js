/**
 * How AI calls are served. Read lazily from process.env so tests can override it.
 *
 * AI_MODE
 *   live    (default) real providers: groq / gemini / openrouter
 *   ollama  every arena model is served by a local Ollama model (unlimited, free)
 *   mock    every call returns deterministic "[MOCK]" text (tests, UI work). Not allowed in production.
 *
 * AI_CACHE  (works in any mode)
 *   off        (default)
 *   readwrite  record responses to backend/.cache/ai and reuse them for identical requests
 *   readonly   replay only: a request that was never recorded fails instead of calling the API
 *
 * OLLAMA_MODELS  comma-separated local models, e.g. "qwen3:1.7b,llama3.2:3b"
 */
export const AI_MODES = ['live', 'ollama', 'mock'];
export const CACHE_MODES = ['off', 'readwrite', 'readonly'];

export function getAiMode() {
  const mode = (process.env.AI_MODE || 'live').toLowerCase().trim();
  return AI_MODES.includes(mode) ? mode : 'live';
}

export function getCacheMode() {
  const mode = (process.env.AI_CACHE || 'off').toLowerCase().trim();
  return CACHE_MODES.includes(mode) ? mode : 'off';
}

export function getOllamaModels() {
  return (process.env.OLLAMA_MODELS || 'qwen3:1.7b')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True when responses do not come from the real arena models, so votes must not move Elo. */
export function isSimulatedMode() {
  return getAiMode() !== 'live';
}
