/**
 * Arena battle categories — used in Arena form and Leaderboard filter.
 */
export const CATEGORIES = ['General', 'Coding', 'Math', 'Reasoning', 'Creative'];

/**
 * Category names mapping (clean textual representation).
 */
export const CATEGORY_ICONS = {
  General: 'General',
  Coding: 'Coding',
  Math: 'Math',
  Reasoning: 'Reasoning',
  Creative: 'Creative',
};

/**
 * Leaderboard category filter — includes "All" as global view.
 */
export const LB_CATEGORIES = ['All', 'General', 'Coding', 'Math', 'Reasoning', 'Creative'];

/**
 * Category-specific example prompts to seed the prompt textarea.
 */
export const CATEGORY_PLACEHOLDERS = {
  Coding: 'e.g. Write a Python function for binary search...',
  Math: 'e.g. Solve integral of x^2 * e^x dx step by step...',
  Reasoning: 'e.g. A bat and ball cost $1.10. The bat costs $1 more than the ball...',
  Creative: 'e.g. Write a short sci-fi story about quantum AI...',
  General: 'e.g. Give 3 quick tips to stay fit and healthy...',
};

/**
 * Random prompts per category — used by the "Random prompt" button in the Arena.
 */
export const RANDOM_PROMPTS = {
  General: [
    'What are 3 underrated habits that dramatically improve focus and mental clarity?',
    'Explain the concept of opportunity cost with a real-world everyday example.',
    'What is the difference between intelligence and wisdom?',
    'Give me a compelling argument for and against social media.',
    'What makes a great leader? Describe 5 key traits with examples.',
  ],
  Coding: [
    'Write a Python function that finds the longest palindromic substring in a string.',
    'Implement a debounce function in JavaScript with TypeScript types.',
    'Explain the difference between BFS and DFS, then implement both in Python.',
    'Write a SQL query to find the top 3 products by revenue per category.',
    'Design a rate limiter in Python using a sliding window algorithm.',
  ],
  Math: [
    'Solve the integral of x² · eˣ dx step by step using integration by parts.',
    'Prove that the square root of 2 is irrational.',
    'Explain Bayes theorem with a worked medical diagnosis example.',
    'What is the sum of the infinite series 1 + 1/2 + 1/4 + 1/8 + ...? Show derivation.',
    'Find all solutions to the equation z³ = 1 in the complex plane.',
  ],
  Reasoning: [
    'A bat and ball cost $1.10 in total. The bat costs $1.00 more than the ball. How much does the ball cost?',
    'There are 3 boxes: one has apples, one has oranges, one has both. All labels are wrong. You can pick one fruit from one box. How do you label all correctly?',
    'If all Bloops are Razzies, and all Razzies are Lazzies, are all Bloops definitely Lazzies?',
    'A man builds a house with four walls, each facing south. A bear walks by. What color is the bear?',
    'You have two ropes, each takes exactly 1 hour to burn but burns unevenly. How do you measure 45 minutes?',
  ],
  Creative: [
    'Write a 200-word short story where the villain turns out to be a time-traveling librarian.',
    'Compose a haiku sequence (5 haikus) about the lifecycle of a star.',
    'Write a product listing for a magic potion that causes people to speak only in rhymes.',
    'Describe a futuristic city in the year 2150 where AI and humans share equal governance.',
    'Write a dialogue between Isaac Newton and a modern-day machine learning researcher.',
  ],
};

/**
 * Returns a random prompt string for a given category.
 * @param {string} category
 * @returns {string}
 */
/** A few distinct example prompts for a topic (used as one-tap suggestions). */
export function getExamplePrompts(category, n = 3) {
  const pool = [...(RANDOM_PROMPTS[category] || RANDOM_PROMPTS.General)];
  return pool.slice(0, n);
}

export function getRandomPrompt(category) {
  const pool = RANDOM_PROMPTS[category] || RANDOM_PROMPTS.General;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Provider metadata for badge icons and accent colors.
 */
export const PROVIDER_META = {
  Groq: {
    name: 'Groq',
    color: '#f97316',
    dotColor: '#f97316',
    bgColor: 'rgba(249, 115, 22, 0.08)',
    borderColor: '#23272e',
    tag: 'LPU inference',
  },
  Google: {
    name: 'Google',
    color: '#4285f4',
    dotColor: '#4285f4',
    bgColor: 'rgba(66, 133, 244, 0.08)',
    borderColor: '#23272e',
    tag: 'DeepMind',
  },
  OpenRouter: {
    name: 'OpenRouter',
    color: '#a855f7',
    dotColor: '#a855f7',
    bgColor: 'rgba(168, 85, 247, 0.08)',
    borderColor: '#23272e',
    tag: 'Gateway',
  },
};

/**
 * Multi-provider model pool for Named Playground and Arena evaluations.
 */
export const AVAILABLE_MODELS = [
  // Keep in sync with backend/src/config/freeModels.js (the backend only accepts these).
  // ── Groq (Ultra-Fast LPUs) ──
  {
    id: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B (Groq)',
    shortName: 'GPT-OSS 120B',
    provider: 'Groq',
    contextWindow: '128K',
    strengths: ['Reasoning', 'Coding', 'Long context'],
    description: 'High-capacity 120-billion parameter model served on Groq LPUs.',
  },
  {
    id: 'openai/gpt-oss-20b',
    name: 'GPT-OSS 20B (Groq)',
    shortName: 'GPT-OSS 20B',
    provider: 'Groq',
    contextWindow: '128K',
    strengths: ['Low latency', 'General QA', 'Math'],
    description: 'Lightweight 20B reasoning model engineered for fast token generation.',
  },
  {
    id: 'qwen/qwen3.8-27b',
    name: 'Qwen 3.8 27B (Groq)',
    shortName: 'Qwen 3.8 27B',
    provider: 'Groq',
    contextWindow: '32K',
    strengths: ['Multilingual', 'STEM', 'Code'],
    description: 'Alibaba 27B model for multilingual comprehension and code synthesis.',
  },
  {
    id: 'allam-2-7b',
    name: 'Allam 2 7B (Groq)',
    shortName: 'Allam 2 7B',
    provider: 'Groq',
    contextWindow: '8K',
    strengths: ['Arabic & English', 'Conversational', 'Fast'],
    description: 'Compact 7B bilingual Arabic-English model.',
  },

  // ── Google Gemini API ──
  {
    id: 'gemini-3.5-flash',
    name: 'Gemini 3.5 Flash (Google)',
    shortName: 'Gemini 3.5 Flash',
    provider: 'Google',
    contextWindow: '1M',
    strengths: ['Reasoning', 'Coding', '1M context'],
    description: 'Google flash model with thinking; the strongest model in this lineup on LMArena.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash Lite (Google)',
    shortName: 'Gemini 3.5 Flash Lite',
    provider: 'Google',
    contextWindow: '1M',
    strengths: ['1M context', 'Logic', 'Knowledge'],
    description: 'Google DeepMind flash architecture featuring a 1-million token context window.',
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite (Google)',
    shortName: 'Gemini 3.1 Flash Lite',
    provider: 'Google',
    contextWindow: '1M',
    strengths: ['Low latency', 'Summarization', 'High volume'],
    description: 'Previous-generation lightweight Gemini tuned for fast requests.',
  },
  {
    id: 'gemma-4-26b-a4b-it',
    name: 'Gemma 4 26B A4B (Google)',
    shortName: 'Gemma 4 26B',
    provider: 'Google',
    contextWindow: '256K',
    strengths: ['Open weights', 'Efficient MoE', 'General QA'],
    description: 'Google open-weights mixture-of-experts model (about 4B active parameters).',
  },

  // ── OpenRouter Free Models ──
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    name: 'Nemotron 3 Ultra',
    shortName: 'Nemotron 3 Ultra',
    provider: 'OpenRouter',
    contextWindow: '1M',
    strengths: ['Reasoning', 'Instruction following', 'Long context'],
    description: 'NVIDIA largest open model (550B total, 55B active).',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    name: 'Nemotron 3.5 Super',
    shortName: 'Nemotron 3.5 Super',
    provider: 'OpenRouter',
    contextWindow: '1M',
    strengths: ['Technical QA', 'Agentic tasks'],
    description: 'NVIDIA mid-size 120B (12B active) vision-language model, used for text.',
  },
  {
    id: 'nvidia/nemotron-3.5-lightning:free',
    name: 'Nemotron 3.5 Lightning',
    shortName: 'Nemotron 3.5 Lightning',
    provider: 'OpenRouter',
    contextWindow: '1M',
    strengths: ['Instruction following', 'Technical QA', 'Speed'],
    description: 'NVIDIA small, fast 30B (3B active) model.',
  },
];
