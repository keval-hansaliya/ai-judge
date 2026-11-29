import { describe, it, expect } from 'vitest';
import { parseJudgeOutput, extractJsonObject } from '../src/services/judgeParser.js';

const valid = {
  modelA: { accuracy: 8, formatting: 9, logic: 8, conciseness: 7 },
  modelB: { accuracy: 9, formatting: 8, logic: 9, conciseness: 9 },
  verdict: 'B',
  reasoning: 'B is more precise.',
};

describe('parseJudgeOutput', () => {
  it('parses plain JSON and recomputes overallScore', () => {
    const r = parseJudgeOutput(JSON.stringify({ ...valid, modelA: { ...valid.modelA, overallScore: 99 } }));
    expect(r.verdict).toBe('B');
    expect(r.modelA.overallScore).toBe(8);
    expect(r.modelB.overallScore).toBe(8.75);
  });

  it('handles markdown fences and surrounding chatter', () => {
    const text = 'Sure!\n```json\n' + JSON.stringify(valid) + '\n```\nHope this helps {not json}';
    expect(parseJudgeOutput(text).verdict).toBe('B');
  });

  it('handles braces inside strings', () => {
    const text = JSON.stringify({ ...valid, reasoning: 'A used {curly} braces }' });
    expect(parseJudgeOutput(text).reasoning).toContain('{curly}');
  });

  it('normalizes verdict case', () => {
    expect(parseJudgeOutput(JSON.stringify({ ...valid, verdict: 'tie' })).verdict).toBe('TIE');
  });

  it.each([
    ['no JSON', 'A is better'],
    ['bad verdict', JSON.stringify({ ...valid, verdict: 'C' })],
    ['score out of range', JSON.stringify({ ...valid, modelA: { ...valid.modelA, logic: 42 } })],
    ['missing model', JSON.stringify({ modelA: valid.modelA, verdict: 'A' })],
    ['truncated', JSON.stringify(valid).slice(0, 40)],
  ])('rejects %s', (_label, text) => {
    expect(() => parseJudgeOutput(text)).toThrow();
  });
});

describe('extractJsonObject', () => {
  it('returns the first balanced object', () => {
    expect(extractJsonObject('x {"a":{"b":1}} y {"c":2}')).toBe('{"a":{"b":1}}');
  });
});
