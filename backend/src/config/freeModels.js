/**
 * The arena's active model lineup (free tiers of Groq, Google Gemini and OpenRouter).
 *
 * Only these models are picked for battles, the playground, the benchmark and the recommender.
 * Models that were removed stay in the database so their battle history is kept; they are
 * simply no longer "active" (see services/modelCatalog.js).
 *
 * `lmarena` is the model's exact name on the public LMArena text leaderboard
 * (lmarena-ai/leaderboard-dataset), used to show the real-world rating next to this arena's own.
 * null = not listed on LMArena.
 *
 * Lineup last verified 2026-11-28: every model answered a test request on the free keys.
 * Removed that day because OpenRouter no longer serves them for free: DeepSeek V4 Flash,
 * Liquid LFM 2.5, Ling 3.0 Flash Fin, Cohere North Mini Code, Dots 3 Note Preview.
 */
export const FREE_MODELS = [
  // ── Groq ──
  {
    name: "GPT-OSS 120B (Groq)",
    provider: "groq",
    modelId: "openai/gpt-oss-120b",
    lmarena: "gpt-oss-120b",
    contextWindow: "128K",
    strengths: ["Frontier Reasoning", "Coding", "Long Context"],
    description: "High-capacity 120-billion parameter open model served with blazing speed on Groq LPUs."
  },
  {
    name: "GPT-OSS 20B (Groq)",
    provider: "groq",
    modelId: "openai/gpt-oss-20b",
    lmarena: "gpt-oss-20b",
    contextWindow: "128K",
    strengths: ["Instant Speed", "General QA", "Math"],
    description: "Lightweight 20B reasoning model engineered for near-instantaneous token generation."
  },
  {
    name: "Qwen 3.8 27B (Groq)",
    provider: "groq",
    modelId: "qwen/qwen3.8-27b",
    lmarena: "Qwen3.8-27B",
    contextWindow: "32K",
    strengths: ["Multilingual", "STEM", "Code"],
    description: "Alibaba's advanced 27B model renowned for deep multilingual comprehension and coding."
  },
  {
    name: "Allam 2 7B (Groq)",
    provider: "groq",
    modelId: "allam-2-7b",
    lmarena: null,
    contextWindow: "8K",
    strengths: ["Arabic & English", "Conversational", "Concise"],
    description: "Compact 7B bilingual Arabic-English model. Not listed on LMArena."
  },

  // ── Google Gemini API ──
  {
    name: "Gemini 3.5 Flash (Google)",
    provider: "gemini",
    modelId: "gemini-3.5-flash",
    lmarena: "Gemini 3.5 Flash (High)",
    contextWindow: "1M",
    strengths: ["Reasoning", "Coding", "Massive 1M Context"],
    description: "Google's flagship-class flash model with thinking. The strongest model in this lineup on LMArena."
  },
  {
    name: "Gemini 3.5 Flash Lite (Google)",
    provider: "gemini",
    modelId: "gemini-3.5-flash-lite",
    lmarena: "Gemini 3.5 Flash-Lite",
    contextWindow: "1M",
    strengths: ["Massive 1M Context", "Deep Logic", "General Knowledge"],
    description: "Google DeepMind's efficient flash architecture featuring an industry-leading 1-million token context window."
  },
  {
    name: "Gemini 3.1 Flash Lite (Google)",
    provider: "gemini",
    modelId: "gemini-3.1-flash-lite",
    lmarena: "Gemini 3.1 Flash-Lite Preview",
    contextWindow: "1M",
    strengths: ["Low Latency", "Summarization", "High Volume"],
    description: "Previous-generation lightweight Gemini, tuned for fast, high-volume requests."
  },
  {
    name: "Gemma 4 26B A4B (Google)",
    provider: "gemini",
    modelId: "gemma-4-26b-a4b-it",
    lmarena: "Gemma 4 26B A4B",
    contextWindow: "256K",
    strengths: ["Open Weights", "Efficient MoE", "General QA"],
    description: "Google's open-weights mixture-of-experts model (26B total, about 4B active per token)."
  },

  // ── OpenRouter free tier ──
  {
    name: "Nemotron 3 Ultra (Free)",
    provider: "openrouter",
    modelId: "nvidia/nemotron-3-ultra-550b-a55b:free",
    lmarena: "NVIDIA-Nemotron-3-Ultra-550B-A55B (NVFP4)",
    contextWindow: "1M",
    strengths: ["Reasoning", "Instruction Following", "Long Context"],
    description: "NVIDIA's largest open model (550B total, 55B active parameters)."
  },
  {
    name: "Nemotron 3.5 Super (Free)",
    provider: "openrouter",
    modelId: "nvidia/nemotron-3.5-super-vl:free",
    lmarena: "NVIDIA-Nemotron-3.5-Super-VL-120B-A12B (NVFP4)",
    contextWindow: "1M",
    strengths: ["Technical QA", "Agentic Tasks", "Vision-Language"],
    description: "NVIDIA's mid-size 120B (12B active) vision-language model, used here for text."
  },
  {
    name: "Nemotron 3.5 Lightning (Free)",
    provider: "openrouter",
    modelId: "nvidia/nemotron-3.5-lightning:free",
    lmarena: "NVIDIA-Nemotron-3.5-Lightning-30B-A3B (NVFP4)",
    contextWindow: "1M",
    strengths: ["Instruction Adherence", "Technical QA", "Speed"],
    description: "NVIDIA's small, fast 30B (3B active) model tuned for precise instruction following."
  }
];
