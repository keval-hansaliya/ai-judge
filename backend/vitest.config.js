import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    // Tests must never touch the real database or real AI providers.
    env: {
      AI_MODE: 'mock',
      AI_CACHE: 'off',
      MOCK_LATENCY_MS: '0',
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/unused',
      POSTGRES_URI: 'postgresql://test:test@127.0.0.1:1/unused',
      JWT_SECRET: 'test-secret',
      PORT: '0',
      GROQ_API_KEY: '',
      GEMINI_API_KEY: '',
      OPENROUTER_API_KEY: '',
    },
  },
});
