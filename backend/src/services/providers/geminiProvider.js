import { ProviderError, errorFromResponse, errorFromException } from './providerError.js';
import { toMessages, readSSE } from './textUtils.js';
import { MAX_OUTPUT_TOKENS } from './openAICompatibleProvider.js';
import { ARENA_HYPERPARAMETERS } from '../../config/hyperparameters.js';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiProvider {
  constructor() {
    this.name = 'gemini';
  }

  _formatContents(promptOrMessages) {
    let systemInstruction;
    const contents = [];
    for (const msg of toMessages(promptOrMessages)) {
      if (msg.role === 'system') {
        systemInstruction = { parts: [{ text: msg.content }] };
      } else {
        contents.push({ role: msg.role === 'assistant' ? 'model' : 'user', parts: [{ text: msg.content }] });
      }
    }
    if (contents.length === 0) contents.push({ role: 'user', parts: [{ text: '' }] });
    return { contents, systemInstruction };
  }

  _normalizeModelId(modelId) {
    return modelId.startsWith('models/') ? modelId : `models/${modelId}`;
  }

  async _post(modelId, method, options, promptOrMessages) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new ProviderError({ kind: 'config', provider: this.name, modelId, message: 'gemini is not configured (missing GEMINI_API_KEY).' });
    }

    const { contents, systemInstruction } = this._formatContents(promptOrMessages);
    const temperature = options.temperature ?? ARENA_HYPERPARAMETERS.temperature;
    const top_p = options.top_p ?? ARENA_HYPERPARAMETERS.top_p;
    // Gemini "thinking" models spend output tokens on hidden reasoning, so a small budget
    // yields empty answers. Use the shared ceiling instead of the caller's smaller value.
    const max_tokens = MAX_OUTPUT_TOKENS;

    const body = {
      contents,
      generationConfig: {
        temperature,
        topP: top_p,
        maxOutputTokens: max_tokens,
        ...(options.expectJson ? { responseMimeType: 'application/json' } : {}),
      },
      ...(systemInstruction ? { systemInstruction } : {}),
    };

    const url = `${BASE_URL}/${this._normalizeModelId(modelId)}:${method}`;
    const init = {
      method: 'POST',
      // Key in a header, not the URL, so it never shows up in logs.
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000),
    };

    let response;
    try {
      response = await fetch(url, init);
      // One quick retry on a transient 503. Never retry 429: it just burns more quota.
      if (response.status === 503) {
        await new Promise((r) => setTimeout(r, 800));
        response = await fetch(url, { ...init, signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) });
      }
    } catch (err) {
      throw errorFromException(this.name, modelId, err);
    }
    if (!response.ok) throw await errorFromResponse(this.name, modelId, response);
    return { response, hyperparameters: { temperature, top_p, max_tokens } };
  }

  async generateResponse(modelId, promptOrMessages, options = {}) {
    const start = Date.now();
    const { response, hyperparameters } = await this._post(modelId, 'generateContent', options, promptOrMessages);

    let data;
    try {
      data = await response.json();
    } catch (err) {
      throw errorFromException(this.name, modelId, err);
    }
    const candidate = data.candidates?.[0];
    const text = (candidate?.content?.parts || []).map((p) => (p.thought ? '' : p.text || '')).join('').trim();
    if (!text) {
      throw new ProviderError({ kind: 'empty', provider: this.name, modelId, message: `gemini (${modelId}) returned an empty response (finishReason: ${candidate?.finishReason || 'unknown'}).` });
    }

    const finishReason = candidate?.finishReason || 'STOP';
    if (options.includeMetadata) {
      return { text, latencyMs: Date.now() - start, finishReason, isTruncated: finishReason === 'MAX_TOKENS', usage: data.usageMetadata || null, hyperparameters };
    }
    return text;
  }

  async streamResponse(modelId, promptOrMessages, onChunk, options = {}) {
    const start = Date.now();
    const { response, hyperparameters } = await this._post(modelId, 'streamGenerateContent?alt=sse', options, promptOrMessages);

    let fullText = '';
    let finishReason = null;
    try {
      await readSSE(response.body, (json) => {
        const candidate = json.candidates?.[0];
        if (candidate?.finishReason) finishReason = candidate.finishReason;
        const chunk = (candidate?.content?.parts || []).map((p) => (p.thought ? '' : p.text || '')).join('');
        if (chunk) {
          fullText += chunk;
          if (typeof onChunk === 'function') onChunk(chunk);
        }
      });
    } catch (err) {
      throw errorFromException(this.name, modelId, err);
    }

    if (!fullText.trim()) {
      throw new ProviderError({ kind: 'empty', provider: this.name, modelId, message: `gemini (${modelId}) streamed an empty response.` });
    }
    if (options.includeMetadata) {
      return { text: fullText, latencyMs: Date.now() - start, finishReason: finishReason || 'STOP', isTruncated: finishReason === 'MAX_TOKENS', hyperparameters };
    }
    return fullText;
  }
}
