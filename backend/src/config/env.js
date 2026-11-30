import 'dotenv/config';
import { getAiMode, getCacheMode } from './aiMode.js';

const requiredEnv = [
  "POSTGRES_URI",
  "DATABASE_URL",
  "JWT_SECRET",
  "PORT",
];

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

const aiMode = getAiMode();

if (aiMode === 'mock' && process.env.NODE_ENV === 'production') {
  throw new Error("AI_MODE=mock is for development and tests only and cannot run with NODE_ENV=production.");
}

// Cloud keys are only needed when real cloud models are called.
if (aiMode === 'live' && !process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) {
  throw new Error("At least one AI provider API key (GROQ_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY) must be configured. For offline development set AI_MODE=ollama or AI_MODE=mock.");
}

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  AI_MODE: aiMode,
  AI_CACHE: getCacheMode(),
  POSTGRES_URI: process.env.POSTGRES_URI,
  DATABASE_URL: process.env.DATABASE_URL,
  JWT_SECRET: process.env.JWT_SECRET,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  PORT: process.env.PORT,
  // Optional: OAuth 2.0 Web client ID from Google Cloud Console. Google sign-in is off without it.
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID?.trim() || null,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '')).filter(Boolean)
    : ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:5175', 'http://localhost:3000']
};