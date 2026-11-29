import { useState } from 'react';

const THINK_BLOCK_LEADING = /^\s*<(?:think|thought|tool|output|scratchpad)>[\s\S]*?<\/(?:think|thought|tool|output|scratchpad)>\s*/gi;
const THINK_BLOCK = /<(?:think|thought|tool|output|scratchpad)>[\s\S]*?<\/(?:think|thought|tool|output|scratchpad)>/gi;
const THINK_UNCLOSED = /^\s*<(?:think|thought|tool|output|scratchpad)>[\s\S]*/gi;
const LIST_NO_SPACE = /^(\s*\d+)\.([A-Za-z])/gm;

/** Removes <think>…</think>-style reasoning blocks (and an unclosed one mid-stream). */
export function cleanResponseText(rawText) {
  if (!rawText) return '';
  let cleaned = rawText.replace(THINK_BLOCK_LEADING, '').replace(THINK_BLOCK, '');
  cleaned = cleaned.replace(THINK_UNCLOSED, '');
  cleaned = cleaned.replace(LIST_NO_SPACE, '$1. $2');
  return cleaned.trim();
}

export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = (text) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };
  return [copied, copy];
}
