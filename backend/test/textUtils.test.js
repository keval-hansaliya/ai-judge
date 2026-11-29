import { describe, it, expect } from 'vitest';
import { stripThinking, createThinkFilter } from '../src/services/providers/textUtils.js';

describe('stripThinking', () => {
  it('removes think blocks', () => {
    expect(stripThinking('<think>secret</think>\nAnswer')).toBe('Answer');
  });
  it('removes an unterminated think block', () => {
    expect(stripThinking('<think>still thinking...')).toBe('');
  });
});

describe('createThinkFilter', () => {
  const run = (chunks) => {
    const f = createThinkFilter();
    return chunks.map((c) => f.push(c)).join('') + f.flush();
  };

  it('hides thinking split across chunks', () => {
    expect(run(['<th', 'ink>hidden', ' stuff</thi', 'nk>Visible ', 'answer'])).toBe('Visible answer');
  });

  it('passes normal text with < characters through', () => {
    expect(run(['if a < b ', 'then x <= 3'])).toBe('if a < b then x <= 3');
  });

  it('passes tags that are not think tags', () => {
    expect(run(['use <div>', 'here</div>'])).toBe('use <div>here</div>');
  });
});
