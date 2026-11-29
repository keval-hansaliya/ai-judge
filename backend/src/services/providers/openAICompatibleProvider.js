import { ProviderError, errorFromResponse, errorFromException } from './providerError.js';
import { stripThinking, createThinkFilter, toMessages, readSSE } from './textUtils.js';
import { ARENA_HYPERPARAMETERS } from '../../config/hyperparameters.js';

/** Hard ceiling applied identically to every provider so battles are fair. */
export const MAX_OUTPUT_TOKENS = 2048;

/**
 * One implementation for every OpenAI-compatible chat completions API
 * (Groq, OpenRouter, Ollama, Cerebras, Mistral, GitHub Models, ...).
 *
 * config:
 *   name        provider name used in errors/logs
 *   baseUrl     e.g. "https://api.groq.com/openai/v1"
 *   apiKey      () => string | undefined   (lazy so tests can stub env)
 *   requiresKey whether a missing key is a config error (false for Ollama)
 *   headers     extra headers
 *   extraBody   (modelId, options) => object merged into the request body
 *   timeoutMs   request timeout
 */
export class OpenAICompatibleProvider {
  constructor(config) {
    this.name = config.name;
    this.baseUrl = config.baseUrl;
    this.apiKey = config.apiKey || (() => undefined);
    this.requiresKey = config.requiresKey ?? true;
    this.headers = config.headers || {};
    this.extraBody = config.extraBody || (() => ({}));
    this.timeoutMs = config.timeoutMs ?? 60000;
  }

  _buildRequest(modelId, promptOrMessages, options, stream) {
    const key = this.apiKey();
    if (this.requiresKey && !key) {
      throw new ProviderError({
        kind: 'config',
        provider: this.name,
        modelId,
        message: `${this.name} is not configured (missing API key).`,
      });
    }

    const temperature = options.temperature ?? ARENA_HYPERPARAMETERS.temperature;
    const top_p = options.top_p ?? ARENA_HYPERPARAMETERS.top_p;
    const max_tokens = Math.min(options.max_tokens ?? ARENA_HYPERPARAMETERS.max_tokens, MAX_OUTPUT_TOKENS);

    const body = {
      model: modelId,
      messages: toMessages(promptOrMessages),
      temperature,
      top_p,
      max_tokens,
      ...(stream ? { stream: true } : {}),
      ...this.extraBody(modelId, options),
    };

    const headers = {
      'Content-Type': 'application/json',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
      ...this.headers,
    };

    return { body, headers, hyperparameters: { temperature, top_p, max_tokens } };
  }

  async _post(modelId, request, callerSignal) {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    let response;
    try {
      response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        // Abort on timeout OR when the caller cancels (client disconnected, other slot failed).
        signal: callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout,
      });
    } catch (err) {
      throw errorFromException(this.name, modelId, err);
    }
    if (!response.ok) throw await errorFromResponse(this.name, modelId, response);
    return response;
  }

  async generateResponse(modelId, promptOrMessages, options = {}) {
    const start = Date.now();
    const request = this._buildRequest(modelId, promptOrMessages, options, false);
    const response = await this._post(modelId, request, options.signal);

    let data;
    try {
      data = await response.json();
    } catch (err) {
      throw errorFromException(this.name, modelId, err);
    }

    const choice = data.choices?.[0];
    const msg = choice?.message;
    // Reasoning is only a last resort when a reasoning model emitted no visible content.
    const text = stripThinking(msg?.content || '') || stripThinking(msg?.reasoning || '');
    if (!text) {
      throw new ProviderError({ kind: 'empty', provider: this.name, modelId, message: `${this.name} (${modelId}) returned an empty response.` });
    }

    const finishReason = choice?.finish_reason || 'stop';
    if (options.includeMetadata) {
      return {
        text,
        latencyMs: Date.now() - start,
        finishReason,
        isTruncated: finishReason === 'length',
        usage: data.usage || null,
        hyperparameters: request.hyperparameters,
      };
    }
    return text;
  }

  async streamResponse(modelId, promptOrMessages, onChunk, options = {}) {
    const start = Date.now();
    const request = this._buildRequest(modelId, promptOrMessages, options, true);
    const response = await this._post(modelId, request, options.signal);

    const filter = createThinkFilter();
    let fullText = '';
    let reasoning = '';
    let finishReason = null;
    const emit = (text) => {
      if (!text) return;
      fullText += text;
      if (typeof onChunk === 'function') onChunk(text);
    };

    try {
      await readSSE(response.body, (json) => {
        if (json.error) {
          throw new ProviderError({
            kind: 'overloaded',
            provider: this.name,
            modelId,
            message: `${this.name} (${modelId}) stream error: ${json.error.message || 'unknown'}`,
          });
        }
        const choice = json.choices?.[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        if (choice?.delta?.content) emit(filter.push(choice.delta.content));
        else if (choice?.delta?.reasoning) reasoning += choice.delta.reasoning;
      });
    } catch (err) {
      throw errorFromException(this.name, modelId, err);
    }
    emit(filter.flush());

    if (!fullText.trim() && reasoning.trim()) emit(stripThinking(reasoning));
    if (!fullText.trim()) {
      throw new ProviderError({ kind: 'empty', provider: this.name, modelId, message: `${this.name} (${modelId}) streamed an empty response.` });
    }

    if (options.includeMetadata) {
      return {
        text: fullText.trim(),
        latencyMs: Date.now() - start,
        finishReason: finishReason || 'stop',
        isTruncated: finishReason === 'length',
        hyperparameters: request.hyperparameters,
      };
    }
    return fullText.trim();
  }
}
