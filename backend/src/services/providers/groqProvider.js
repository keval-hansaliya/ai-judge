import { OpenAICompatibleProvider } from './openAICompatibleProvider.js';

export class GroqProvider extends OpenAICompatibleProvider {
  constructor() {
    super({
      name: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: () => process.env.GROQ_API_KEY,
      timeoutMs: 60000,
      // Hide internal reasoning for models that support reasoning_format.
      extraBody: (modelId) =>
        /gpt-oss|qwen|deepseek/.test(modelId) ? { reasoning_format: 'hidden' } : {},
    });
  }
}
