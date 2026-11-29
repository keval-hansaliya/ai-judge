# AI Judge Arena

Blind side-by-side LLM battles. Users vote on two anonymous responses, the votes produce a Bradley–Terry leaderboard with 95% confidence intervals (overall and per category), and an LLM-as-judge plus a standard benchmark suite grade the models automatically.

**Stack:** React + Vite · Express · Prisma + PostgreSQL · SSE streaming · Groq / Gemini / OpenRouter (free tiers) · Ollama (local)

## Architecture

```
frontend (React)  ──SSE──▶  /api/v1/battles/stream
                                 │
                       battle.controller.js
                                 │  pickBattlePair + runWithFallback
                                 ▼
                         ai.service.js ── AI_MODE ──▶ live:   groq | gemini | openrouter
                           │      │                   ollama: local models
                           │      │                   mock:   deterministic "[MOCK]" text
                           │      └─ quotaTracker (skips models cooling down after a 429)
                           └─ responseCache (AI_CACHE record/replay)
```

- **Providers** (`backend/src/services/providers/`) all throw a typed `ProviderError` whose `kind` is one of `rate_limit | overloaded | network | empty | auth | bad_request | config`. Fallback switches models **only** on transient kinds. A bad key or an unknown model fails loudly.
- **No fake output.** If every model is rate-limited the user gets `All models are rate-limited, try again in ~Ns`. The judge returns 503 instead of inventing scores.
- **Votes** run in a row-locked transaction, only the battle owner can vote, and battles containing simulated text can never be counted.
- **The AI judge is offered only after the human vote**, so its verdict cannot influence the vote.

## Model lineup

11 free-tier models (Groq, Gemini API, OpenRouter), listed in `backend/src/config/freeModels.js`. **10 of the 11 are on LMArena's public leaderboard**, ranked from #21 (Gemini 3.5 Flash) to #270 (GPT-OSS 20B) of 427, so this arena's ranking can be checked against a real-world one. Allam 2 7B is the exception.

The lineup was last verified on 2026-11-28: every model answered a test request on the free keys. Models that leave the lineup are not deleted. They keep their battle history but are no longer picked for battles, and the leaderboard hides them. To add new lineup models to the database: `npm run sync:models -- --dry-run`, then `npm run sync:models` (it only adds, never deletes).

## Rating method

The leaderboard is computed from the battle history on every request (`backend/src/services/bradleyTerry.service.js`):

- **Bradley–Terry**, fitted to all counted votes at once. Unlike online Elo, the result does not depend on the order votes arrived in. A tie counts as half a win for each side.
- **95% intervals** from 200 bootstrap refits (seeded, so they are stable between requests), for both the rating and the rank.
- **A weak Gaussian prior** (σ = 1 logit ≈ 174 points) keeps unbeaten models with few votes finite and pulls them towards 1000. Its effect fades as votes accumulate.
- **Elo** (K = 32) is still shown, replayed from the same votes, only for comparison.
- Checked against an independent Python implementation on 57k real Arena votes: the scores match within 0.1 points.

## Demo data

`prisma/seedRichData.js` writes 36 battles with hand-written responses and winners chosen from a fixed tier table, to fill the UI during development. **They are not real votes.** The leaderboard identifies them (`votedAt === createdAt`, which a real vote can never produce) and hides them unless you click *Show demo data*, which labels them. `npm run audit:simulated` counts them. Note that the running Elo stored on each `Model` row, shown in the post-vote banner and used by the recommender, still includes them.

## Offline evaluation

[`experiments/`](experiments/README.md) runs two experiments on public human-preference data, with no API calls:

1. **Rating methodology** on 57,477 Chatbot Arena votes: online Elo moves a model by a median of 27 rank places when the same votes are replayed in a different order; an 11-model arena needs about 1,000 votes before its ranking settles.
2. **LLM-as-judge reliability** on MT-Bench expert judgments: GPT-4 agrees with experts 85.6% of the time (experts agree with each other 82.7%), but changes its verdict in 15.8% of cases when A and B are swapped.

The leaderboard's *Reference* tab shows LMArena's current official text leaderboard (published 2026-11-22, [lmarena-ai/leaderboard-dataset](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset)) by category, plus the 2023–24 methods data. The arena tab shows each model's LMArena rank next to its own rating, and the rank correlation between the two.

## Developing without burning API quota

| Mode | Command | Cost | Use it for |
|---|---|---|---|
| Mock | `npm run dev:mock` | free, instant | UI work, error flows (add `[mock:429]` to a prompt) |
| Ollama | `npm run dev:ollama` | free, unlimited, slower on CPU | realistic answers, judge prompt tuning |
| Live + cache | `AI_CACHE=readwrite npm run dev` | quota spent once per unique request | final checks with real models |
| Tests | `npm test` | free, no network, no DB | everything else |

In mock and Ollama mode, **votes are previews only**: they show the Elo change but never write it.

### Ollama setup

```bash
ollama pull qwen3:1.7b
ollama pull llama3.2:3b
cd backend && npm run dev:ollama      # reads .env.ollama
```

Each arena model is mapped to one of `OLLAMA_MODELS`. On a laptop with no GPU, 1–4B models are the practical size.

### Simulating failures in mock mode

Add one of these to a prompt: `[mock:429]` `[mock:500]` `[mock:timeout]` `[mock:auth]` `[mock:empty]` `[mock:badjson]`. To target a single model, use `[mock:429:groq/openai/gpt-oss-20b]`.

### Record & replay

- `AI_CACHE=readwrite` saves every response to `backend/.cache/ai/` and reuses it for identical requests.
- `AI_CACHE=readonly` serves only recorded responses and fails for anything new. Use it for demos or offline work.

## Setup

```bash
cd backend
cp .env.example .env          # fill in DATABASE_URL, JWT_SECRET, at least one API key (or AI_MODE=mock)
npm install
npx prisma migrate deploy
npm run dev

cd ../frontend
npm install
npm run dev
```

> ⚠️ Use a **local or dev database** for development. `dev:mock` and `dev:ollama` still create battle rows in whatever `DATABASE_URL` points at.

## Tests

```bash
cd backend && npm test
```

Covers Elo, Bradley–Terry (accuracy, order independence, intervals), the leaderboard rules (demo and simulated battles, category validation), error classification and retry hints, the fallback/quota logic, the judge JSON parser, all providers (with a stubbed `fetch`), record/replay, and controller rules (ownership, the vote dry-run, rejecting simulated battles, validation). CI runs them on every push (`.github/workflows/backend-tests.yml`) with no keys.

## Repairing the leaderboard

Older versions replaced rate-limited responses with canned text and still let people vote on it. To see how many votes are affected (read-only):

```bash
cd backend && npm run audit:simulated
```

## Free-tier limits

Limits change often, so check each provider's dashboard. Ways this project stretches the free quota:
- cooldowns learned from `retry-after` / `x-ratelimit-reset-*` / Gemini `retryDelay`, so the app stops sending requests that are certain to fail;
- judge verdicts cached per battle (temperature 0);
- per-user rate limits on battles, the judge, the recommender and the benchmark.
