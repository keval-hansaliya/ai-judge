/**
 * Parses and validates the judge model's JSON output. Pure function — easy to unit test.
 * Throws an Error with a clear message when the output is unusable.
 */
const CRITERIA = ['accuracy', 'formatting', 'logic', 'conciseness'];
const VERDICTS = ['A', 'B', 'TIE'];

/** Finds the first balanced {...} object in text (ignores braces inside strings). */
export function extractJsonObject(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

function normalizeScores(raw, label) {
  if (!raw || typeof raw !== 'object') throw new Error(`Judge output is missing scores for ${label}`);
  const out = {};
  for (const key of CRITERIA) {
    const n = Number(raw[key]);
    if (!Number.isFinite(n) || n < 1 || n > 10) throw new Error(`Judge gave an invalid ${key} score for ${label}: ${raw[key]}`);
    out[key] = n;
  }
  // Recompute instead of trusting the model's arithmetic.
  out.overallScore = Math.round((CRITERIA.reduce((sum, k) => sum + out[k], 0) / CRITERIA.length) * 100) / 100;
  return out;
}

export function parseJudgeOutput(rawText) {
  const json = extractJsonObject(rawText);
  if (!json) throw new Error('Judge did not return a JSON object');

  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(`Judge returned invalid JSON: ${err.message}`);
  }

  const verdict = String(parsed.verdict || '').toUpperCase().trim();
  if (!VERDICTS.includes(verdict)) throw new Error(`Judge returned an invalid verdict: ${parsed.verdict}`);

  return {
    modelA: normalizeScores(parsed.modelA, 'Model A'),
    modelB: normalizeScores(parsed.modelB, 'Model B'),
    verdict,
    reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning.slice(0, 2000) : '',
  };
}
