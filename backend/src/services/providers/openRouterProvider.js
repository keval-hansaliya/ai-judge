import { OpenAICompatibleProvider } from './openAICompatibleProvider.js';
import { ARENA_HYPERPARAMETERS } from '../../config/hyperparameters.js';

export class OpenRouterProvider extends OpenAICompatibleProvider {
  constructor() {
    super({
      name: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: () => process.env.OPENROUTER_API_KEY,
      timeoutMs: 60000,
      headers: {
        'HTTP-Referer': 'https://github.com/keval-hansaliya/ai-judge',
        'X-Title': 'AI Judge MVP',
      },
      extraBody: (_modelId, options) => ({
        frequency_penalty: options.frequency_penalty ?? ARENA_HYPERPARAMETERS.frequency_penalty,
        presence_penalty: options.presence_penalty ?? ARENA_HYPERPARAMETERS.presence_penalty,
      }),
    });
  }
}
