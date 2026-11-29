import { createHash } from 'crypto';
import { generateResponse, msUntilModelAvailable } from './ai.service.js';
import { runWithFallback } from './fallback.service.js';
import { parseJudgeOutput } from './judgeParser.js';
import { ProviderError } from './providers/providerError.js';
import { ApiError } from '../utils/ApiError.js';
import { JUDGE_HYPERPARAMETERS } from '../config/hyperparameters.js';

/**
 * Judge models, strongest first. Small models make poor judges, so there is no tiny-model
 * fallback: if none of these is available the judge reports "unavailable" instead of guessing.
 */
export const JUDGE_MODELS = [
  { id: 'judge-gemini', name: 'Gemini Flash (judge)', provider: 'gemini', modelId: 'models/gemini-3.6-flash' },
  { id: 'judge-groq', name: 'GPT-OSS 120B (judge)', provider: 'groq', modelId: 'openai/gpt-oss-120b' },
];

const JUDGE_SYSTEM_PROMPT = `You are an expert AI Benchmark Judge. Compare Response A and Response B to the user prompt.
Evaluate both responses across 4 criteria: Accuracy, Formatting, Logic, Conciseness (each an integer 1-10).
Judge only the content. Ignore response order and length unless length hurts quality.
Declare a winner ("A", "B", or "TIE") and give a concise reasoning summary.

Output ONLY a JSON object in exactly this format:
{
  "modelA": { "accuracy": 8, "formatting": 9, "logic": 8, "conciseness": 7 },
  "modelB": { "accuracy": 9, "formatting": 8, "logic": 9, "conciseness": 9 },
  "verdict": "B",
  "reasoning": "Model B provided a more precise answer."
}`;

// Judge runs at temperature 0, so the same inputs give the same verdict: cache it and never
// pay quota twice for one battle.
const CACHE_LIMIT = 500;
const judgeCache = new Map();

function cacheKey(prompt, a, b) {
  return createHash('sha256').update(JSON.stringify([prompt, a, b])).digest('hex');
}

// A judge model that is overloaded or too slow is skipped for a while, so the next verdict goes
// straight to a working judge instead of waiting on the same failure again.
const ATTEMPT_TIMEOUT_MS = 25_000;
const SLOW_JUDGE_COOLDOWN_MS = 2 * 60_000;
const judgeCooldownUntil = new Map();

function judgeMsUntilAvailable(m) {
  const local = Math.max(0, (judgeCooldownUntil.get(m.id) ?? 0) - Date.now());
  return Math.max(local, msUntilModelAvailable(m.provider, m.modelId));
}

function remember(key, value) {
  judgeCache.set(key, value);
  if (judgeCache.size > CACHE_LIMIT) judgeCache.delete(judgeCache.keys().next().value);
}

/**
 * Evaluates two responses with an LLM judge.
 * Throws ApiError(503) when no judge is available. It never invents a verdict.
 */
export async function evaluateBattle(prompt, responseA, responseB) {
  const key = cacheKey(prompt, responseA, responseB);
  if (judgeCache.has(key)) return { ...judgeCache.get(key), cached: true };

  const messages = [
    { role: 'system', content: JUDGE_SYSTEM_PROMPT },
    { role: 'user', content: `PROMPT:\n${prompt}\n\nRESPONSE A:\n${responseA}\n\nRESPONSE B:\n${responseB}` },
  ];
  const options = { ...JUDGE_HYPERPARAMETERS, max_tokens: 800, expectJson: true };

  const [primary, ...rest] = JUDGE_MODELS;
  try {
    const { model, result } = await runWithFallback(
      primary,
      JUDGE_MODELS,
      async (m) => {
        let raw;
        try {
          raw = await generateResponse(m.provider, m.modelId, messages, { ...options, signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) });
        } catch (err) {
          if (err instanceof ProviderError && (err.kind === 'overloaded' || err.kind === 'network')) {
            judgeCooldownUntil.set(m.id, Date.now() + SLOW_JUDGE_COOLDOWN_MS);
          }
          throw err;
        }
        try {
          return parseJudgeOutput(raw);
        } catch (parseErr) {
          // Unparseable output is worth one try on the next judge model.
          throw new ProviderError({ kind: 'empty', provider: m.provider, modelId: m.modelId, message: `Judge output unusable: ${parseErr.message}` });
        }
      },
      {
        msUntilAvailable: judgeMsUntilAvailable,
        maxAttempts: rest.length + 1,
        ordered: true, // strongest judge first
        onSwitch: (from, to, err) => console.warn(`[judge] ${from.name} failed (${err.message}). Trying ${to.name}.`),
      }
    );

    const evaluation = { ...result, judgeModel: model.name };
    remember(key, evaluation);
    return evaluation;
  } catch (err) {
    console.warn(`[judge] unavailable: ${err.message}`);
    throw new ApiError(503, 'AI Judge is unavailable right now (all judge models are rate-limited or failing). Please try again later.');
  }
}
