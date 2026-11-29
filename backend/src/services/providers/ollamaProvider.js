import { OpenAICompatibleProvider } from './openAICompatibleProvider.js';

/**
 * Local models through Ollama's OpenAI-compatible endpoint. No API key and no rate
 * limits, so you can develop and test as much as you like.
 *
 *   ollama pull qwen3:1.7b && ollama pull llama3.2:3b
 *   AI_MODE=ollama OLLAMA_MODELS=qwen3:1.7b,llama3.2:3b npm run dev
 *
 * CPU-only machines are slow, hence the long timeout.
 */
export class OllamaProvider extends OpenAICompatibleProvider {
  constructor() {
    super({
      name: 'ollama',
      baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1',
      requiresKey: false,
      timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS) || 300000,
      extraBody: (_modelId, options) =>
        options.expectJson ? { response_format: { type: 'json_object' } } : {},
    });
  }
}
