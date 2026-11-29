/** Removes <think>/<thought> blocks emitted by reasoning models (qwen3, deepseek-r1, ...). */
export function stripThinking(text) {
  return (text || '')
    .replace(/<(think|thought)>[\s\S]*?<\/\1>/gi, '')
    .replace(/^\s*<(?:think|thought)>[\s\S]*/i, '')
    .trim();
}

/**
 * Streaming counterpart of stripThinking: feed chunks in, get only visible text out.
 * Handles tags split across chunk boundaries.
 */
export function createThinkFilter() {
  let buf = '';
  let inThink = false;
  const OPEN = /<(think|thought)>/i;
  const CLOSE = /<\/(think|thought)>/i;
  const MAX_TAG = 10; // length of "</thought>"

  return {
    push(chunk) {
      buf += chunk;
      let out = '';
      while (buf) {
        if (inThink) {
          const m = CLOSE.exec(buf);
          if (!m) { buf = buf.slice(-MAX_TAG); return out; }
          buf = buf.slice(m.index + m[0].length);
          inThink = false;
        } else {
          const m = OPEN.exec(buf);
          if (m) {
            out += buf.slice(0, m.index);
            buf = buf.slice(m.index + m[0].length);
            inThink = true;
            continue;
          }
          // Hold back a possible partial "<think" at the end of the buffer.
          const lt = buf.lastIndexOf('<');
          if (lt !== -1 && buf.length - lt < MAX_TAG && !buf.slice(lt).includes('>')) {
            out += buf.slice(0, lt);
            buf = buf.slice(lt);
          } else {
            out += buf;
            buf = '';
          }
          return out;
        }
      }
      return out;
    },
    flush() {
      const rest = inThink ? '' : buf;
      buf = '';
      return rest;
    },
  };
}

export function toMessages(promptOrMessages) {
  return Array.isArray(promptOrMessages)
    ? promptOrMessages
    : [{ role: 'user', content: promptOrMessages }];
}

/**
 * Incremental SSE line reader shared by all streaming providers.
 * Calls onData(parsedJson) for each `data: {...}` line.
 */
export async function readSSE(body, onData) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ') || trimmed === 'data: [DONE]') continue;
      let json;
      try {
        json = JSON.parse(trimmed.slice(6));
      } catch {
        continue; // partial / keep-alive line
      }
      onData(json);
    }
  }
}
