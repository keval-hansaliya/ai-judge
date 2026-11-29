# AI Judge Arena: UI redesign plan

Status: **built** (2026-11-28), Direction A "Sealed samples", every phase. Before: [`docs/ui-audit/`](ui-audit/). After: [`docs/ui-audit/after/`](ui-audit/after/).

## Outcome

| Measure | Before | After |
|---|---:|---:|
| CSS | 4,820 lines, 7 global files | about 1,450 lines, CSS modules + one token file |
| Hex colors outside the token file | 35 (+57 rgba) | 0 |
| First JS chunk | 598 KB (one bundle) | 234 KB; each page lazy-loaded (Arena 21 KB) |
| `aria-label`s / clickable `<div>`s / `transition: all` | 5 / 4 / 10 | 26 / 0 / 0 |
| Routing | none (tab state) | real URLs, filters in the query string |
| Dependencies | framer-motion + motion | both removed; wouter (router) and self-hosted fonts added |

What changed beyond the visuals:
- **Per-side progress.** The backend sends `end_a` / `end_b` when each side has its final answer (timing only, never the model). Panels show *Thinking… 12 s*, *Writing…*, *Finished in 4.2 s*; voting opens only when both are done.
- **Reveal.** The vote response now includes each model's id, provider and LMArena name; the result shows names and LMArena ranks, not the stored Elo deltas.
- **Leaderboard ranks** count only the current lineup (no gaps from hidden retired models).
- **Database resilience.** Pool keep-alive, longer connect timeout, idle-error handler, one automatic retry for read queries on connection errors; the shell shows *Waking the database…* instead of an error.
- **Dev server** now watches only `src/` and `index.js` (`--watch-path`). This is the intended fix for the self-restarts seen during the audit; the trigger was never pinned down, so watch for it.
- **Known gap:** the Playground has no vote button, but the API would still accept a vote on a named (playground) battle until the pending `Battle.mode` column exists.
- **Visual tests:** `frontend/e2e/capture.py` replays a battle with realistic timing inside the page, so screenshots cost no quota and write nothing.


## 1. What the product is, who it is for, what the UI must do

- **Subject:** a blind taste test for language models. Two anonymous answers to the same prompt, a human picks the better one, and only then are the names revealed. Votes become a ranking with honest uncertainty, checked against LMArena and an AI judge.
- **Audiences:**
  1. **Voters** (classmates, testers): they need to read two long answers side by side and vote quickly.
  2. **Examiners at the viva**: they need to understand in under a minute what the system does and why its numbers can be trusted.
- **The one job of the UI:** make the comparison fair and easy to read, and make the moment of reveal feel like the payoff. Everything else (leaderboard, research findings, tools) supports that loop.

## 2. Audit of the current UI

How it was audited: 22 screenshots at 1440px and 390px, covering every page. They include a simulated battle, vote and judge (the network was mocked, so no quota was spent) and one real battle against the live models (2 model calls, not voted, not saved). Code metrics come from the frontend source.

### 2.1 Overall verdict

The current UI is **clean but generic**. It is a dark SaaS dashboard with an indigo accent, Inter, small monospace labels, rounded bordered cards everywhere, ALL-CAPS eyebrows and middle-dot meta lines. Nothing in it says "blind comparison", and the core moment (the reveal) looks like any other card. It is also visually busy: every block is a bordered card with the same weight, so nothing leads the eye.

### 2.2 Code-level findings

| Metric | Value | What it means |
|---|---:|---|
| CSS lines | 4,820 in 7 files (`App.css` alone 2,382) | One global stylesheet, hard to change safely |
| Distinct hex colors | 35, plus 57 `rgba()` literals | No real palette: colors were picked ad hoc |
| Distinct `font-size` values | 18 | No type scale |
| Distinct `border-radius` values | 11 | No shape system |
| Distinct `box-shadow` values | 22 | No elevation system |
| `transition: all` | 10 | Janky, against guidelines |
| `outline: none` / `:focus-visible` rules | 4 / 3 | Keyboard users often cannot see focus |
| `prefers-reduced-motion` handling in CSS | 1 rule | Animations mostly ignore the user setting |
| `aria-label`s in the whole app | 5 | Icon buttons are unlabeled for screen readers |
| `<div>`/`<span>` with `onClick` | 4 | Should be buttons |
| `"..."` instead of `…` in UI text | 22 | Typographic polish |
| JS bundle | 598 KB in one chunk; both `framer-motion` and `motion` installed | Slow first load, duplicate dependency |
| Routing | None (tab state only) | Refresh loses the page; no deep links for the viva demo |

### 2.3 Page-by-page findings

**App shell** ([desktop-01](ui-audit/desktop-01-arena-empty.png), [mobile-01](ui-audit/mobile-01-arena-empty.png))
- The header uses about 120 px on desktop and about 210 px on mobile. Logo, version chip, subtitle, three provider pills, user chip and sign-out all compete with each other.
- On mobile the six tabs scroll sideways and half of them are hidden.
- The sticky header covers content mid-page ([desktop-05](ui-audit/desktop-05-arena-judge.png)).

**Arena: empty state** ([desktop-01](ui-audit/desktop-01-arena-empty.png))
- "Blind Evaluation Workspace" pill, "EVALUATION DOMAIN", "SUGGESTED PROMPTS:": jargon and ALL-CAPS labels.
- The three "01 / 02 / 03" explainer cards are the most templated thing in the app. On mobile they squeeze into three unreadable columns of 2 to 3 words each.
- The copy still promises "update the global Elo leaderboard". The leaderboard now uses Bradley–Terry.

**Arena: streaming** ([real-slow-model-waiting](ui-audit/real-slow-model-waiting.png))
- In the real run, one side stayed **empty with only "Waiting" for 25+ seconds** while the other finished (a thinking model). There is no skeleton, no elapsed time and no reassurance.
- The vote bar is visible while a side is still empty.

**Arena: responses** ([desktop-03](ui-audit/desktop-03-arena-responses.png))
- The answer panels have a fixed height and **clip the content with no fade or scroll hint**: Model A's last line is cut off.
- The word count and latency in tiny monospace are the least useful information but get top-right placement.
- The prompt card ("Round 1 · Coding") takes a full card for one line.

**Arena: reveal and judge** ([desktop-05](ui-audit/desktop-05-arena-judge.png))
- The reveal is a second card under the answers. The payoff moment has no drama: the names only appear in small type in the panel headers.
- The result card shows **stored Elo deltas** (+16 / −16) that no longer match the leaderboard's Bradley–Terry ratings.
- The judge rubric shows two unlabeled bars per criterion, and A and B are told apart only by tiny ALL-CAPS model chips. It is hard to read who scored what.

**Leaderboard** ([desktop-06](ui-audit/desktop-06-leaderboard.png), [mobile-06](ui-audit/mobile-06-leaderboard.png))
- The content is the strongest part (ratings with intervals, LMArena column), but **three stacked notice boxes** push the table below the fold.
- On mobile **the rating, LMArena and record columns are invisible**: the table only shows rank, model and provider, which defeats the page.

**Benchmarks** ([desktop-08](ui-audit/desktop-08-benchmarks.png))
- Two bar charts repeat the table below them. Bars for 8.25 vs 9.19 out of 10 look almost identical because the axis starts at 0.
- The report covers 5 retired-lineup models and is dated 8 Oct. The UI doesn't tell you it is stale.

**Recommender**
- The "match score 70–99" is invented by the LLM (raised in the earlier evaluation).
- In my mocked test the result did not render. This needs a check against the real response shape.

**Your battles** ([desktop-11](ui-audit/desktop-11-history.png))
- Readable, but every row is a heavy card. Model names are in monospace, a filter row shows counts in chips, and the delete icon has no label.

**Playground** ([desktop-12](ui-audit/desktop-12-playground.png))
- Fine functionally. The model pickers look like text boxes, not selectors, and the "Temp 0.7 · Max 512 tokens" chip repeats the sliders.

### 2.4 Reliability issues that look like UI bugs

These must be fixed before or alongside the redesign, or the new UI will look broken in the viva:

1. **The Neon database connection drops after idle time.** It happened 4 times today and returns 500s ("Can't reach database server"). Fix: pool keep-alive and an idle timeout shorter than Neon's, one automatic retry on connection errors, and a "Waking the database…" state in the UI instead of an error.
2. **The backend dev server restarts itself** (`node --watch`) during use, which killed one real battle mid-request. Find out which file write triggers it, or use `--watch-path=src` so only source changes restart it.

## 3. Strategy: makeover, not rewrite

**Recommendation: replace the whole presentation layer, keep the logic.**

| Keep (works, tested) | Replace |
|---|---|
| `api.js`, `useBattle`, `useAuth`, SSE streaming, keyboard shortcuts | All 7 CSS files, which become one token file plus small per-component styles |
| Backend API, Bradley–Terry, LMArena data | Page layouts and component markup |
| React + Vite | The app shell and navigation, which become real URLs |

Reasons: the logic is tested (114 backend tests) and works. The visual layer is where every problem is. A full rewrite would put the working battle flow at risk weeks before the viva.

**Tooling choice:** plain CSS with custom-property tokens and co-located component CSS files. Why not Tailwind: it would mean learning a framework and touching every file for no visual gain, and it doesn't fix the real problem, which is the missing design system. Add a tiny router (`react-router` or `wouter`, about 2 KB) for real URLs. Keep `framer-motion` and remove the duplicate `motion` package.

## 4. Design direction

The brief leaves the look open. Two directions follow, then a recommendation.

### Direction A, recommended: "Sealed samples"

The vernacular of a blind tasting or a lab trial: two **sealed, labelled samples**, a scoring sheet, then the seals are broken. It is light, precise and calm, with the boldness spent on one thing: **the reveal**.

**Color**

| Token | Hex | Role |
|---|---|---|
| `paper` | `#F4F6F8` | Page background (cool, not cream) |
| `sheet` | `#FFFFFF` | Reading surfaces: the two answers, tables |
| `ink` | `#1B1E24` | Text |
| `graphite` | `#5C6470` | Secondary text, rules |
| `sample-a` | `#2F48D8` | Everything about Model A (ultramarine) |
| `sample-b` | `#D9822B` | Everything about Model B (saffron) |
| `win` / `loss` | `#1E8E5A` / `#C8394F` | Only for results and rating changes |

The A/B pair is the identity of the whole product. Ultramarine and saffron are opposite on the color wheel, stay distinguishable for the common forms of color blindness (check with a simulator), and replace the generic indigo. Every chart, badge and panel that refers to a side uses its sample color, and nothing else uses them.

**Type**
- **Schibsted Grotesk** for the whole interface, headings included. It's a news-grotesk with character, not Inter. The scale comes from a 1.25 ratio: 14 / 16 (body) / 20 / 25 / 31 / 39.
- **IBM Plex Mono** only inside code blocks, never for labels or numbers.
- Numbers (ratings, counts) use the sans with `tabular-nums`.
- Sentence case everywhere. No ALL-CAPS eyebrows.

**Shape and depth**
- Two radii only: 4 px for controls and 10 px for surfaces.
- Depth comes from `sheet` on `paper`, not from shadows. One shadow, used only on the floating vote bar.

**The memorable element: the seal.** Each answer panel has a seal tab ("Sample A" with a small wax-seal mark in its color). On vote, the tab of the chosen side breaks open first, then the other, revealing the model name, provider and LMArena rank, about 600 ms in total. This is the single orchestrated animation in the app. A reduced-motion version swaps the labels instantly.

**Arena layout (desktop)**

```
┌──────────────────────────────────────────────────────────────────────┐
│ AI Judge Arena     Arena  Leaderboard  Your battles  Findings  Tools▾ │  ← one 56px bar
├──────────────────────────────────────────────────────────────────────┤
│  Explain recursion to a beginner in 3 short sentences…   [Coding ▾]  │  ← prompt stays visible
├──────────────────────────────────┬───────────────────────────────────┤
│ ▣ Sample A                       │ ▣ Sample B                        │  ← seal tabs (colored)
│                                  │                                   │
│  answer text, full height,       │  answer text…                     │
│  scrolls together with B         │                                   │
│  (synced scroll toggle)          │  ░░░░░░░ still thinking · 18 s     │  ← per-side progress
│                                  │                                   │
├──────────────────────────────────┴───────────────────────────────────┤
│        [ A is better ]      [ Tie ]      [ B is better ]             │  ← sticky, appears when
│                     Both are bad · Ask a follow-up                    │     both answers finish
└──────────────────────────────────────────────────────────────────────┘
```

On mobile the two samples become a **swipeable pair with an A | B switch** above them, plus a "compare" view that shows them stacked. The vote bar sticks to the bottom with safe-area padding.

**Alignment:** left-aligned text everywhere. The vote bar is the only centered element, because it is the decision point.

### Direction B: "Night match"

This keeps a dark theme, since some people prefer it for long reading sessions. The near-black is replaced with a deep blue-slate (`#141A24`) and the indigo with the same ultramarine/saffron A/B pair, using the same type and layout. It is cheaper, because it is closer to today, but less distinctive.

### Review against the generic defaults

| Default trap | How this plan avoids it |
|---|---|
| Cream background with a terracotta accent | The paper is cool grey and the accents are a functional A/B pair, not decoration |
| Near-black with one acid accent | Direction A is light. In B the color pairs with the data and is not one bright accent |
| SaaS card kit (identical rounded cards, same shadow) | Depth comes from paper vs sheet, only two radii, no card around single lines, one shadow |
| ALL-CAPS eyebrows, middle-dot meta, monospace labels, numbered 01/02/03 cards | All removed. The "how it works" cards become one plain sentence plus a 15-second demo battle |
| Fade-up on every section | One orchestrated reveal. Everything else animates only in response to the user |

## 5. Information architecture

| Today (6 equal tabs) | Proposed |
|---|---|
| Arena, Leaderboard, Benchmarks, Model recommender, Your battles, Playground | **Arena**, **Leaderboard**, **Your battles**, **Findings** (new), and **Tools ▾** (Playground, Benchmarks, Recommender) |

- Each page gets a real URL (`/arena`, `/leaderboard?category=coding&demo=1`, `/battles/123`, `/findings`), so you can bookmark exact states for the viva demo.
- **Findings (new page)** is the research story for examiners. It turns `experiments/results` into four charts:
  1. Elo vs Bradley–Terry: the rank spread when the vote order changes.
  2. How many votes a ranking needs (the 11-model curve, with your current vote count marked).
  3. AI judge vs human agreement, with the 15.8% position flip.
  4. This arena vs LMArena: a scatter of the two ratings with the rank correlation.

  Built with the `dataviz` skill, with sources and licenses under each chart.

## 6. Component inventory

Each component is built once against the tokens:

| Component | Notes |
|---|---|
| `AppBar` | One row. Logo, nav, account menu. Provider status moves into a small "System" popover |
| `SampleBadge` | A/B badge in the sample color. It becomes the model name after the reveal |
| `AnswerPanel` | States: waiting (skeleton + elapsed seconds), streaming, done, error (with retry), revealed |
| `VoteBar` | Sticky. Disabled until both answers finish. Shortcuts A / T / B shown as key caps |
| `RevealSequence` | The one orchestrated animation, plus its reduced-motion variant |
| `JudgeComparison` | Each criterion as a single row: A score, mirrored bars, B score, colored by sample. Verdict in one sentence |
| `RatingInterval` | The existing interval cell, restyled. It doubles as a forest-plot row |
| `DataStatus` | Replaces the three stacked notices: one line, e.g. "1 real vote · 32 demo hidden · too few to rank", with details on expand |
| `SegmentedControl`, `Button`, `Select`, `Toast`, `EmptyState`, `Skeleton`, `Dialog` | Base kit. Every focus, hover and disabled state is designed |

## 7. Phases

Estimates assume one developer working with Claude. Each phase ends with before-and-after screenshots at 1440 and 390 px.

| # | Phase | What ships | Effort |
|---|---|---|---|
| 0 | **Decide** | Choose direction A or B, confirm the IA and fonts | ½ day |
| 1 | **Reliability fixes** | Neon keep-alive and retry, "waking up" state, stop dev-server self-restarts | ½ day |
| 2 | **Foundation** | Tokens file, fonts (self-hosted, `font-display: swap`), base components, router, new `AppBar`, remove duplicate `motion`, code-split pages | 2 days |
| 3 | **Arena** (centerpiece) | New composer, `AnswerPanel` states, synced scroll, sticky `VoteBar`, `RevealSequence`, `JudgeComparison`, mobile A/B switch. Remove the stored-Elo deltas from the result | 3 days |
| 4 | **Leaderboard** | `DataStatus` line, forest-plot ratings, mobile card list (rating visible on phones), LMArena comparison | 1½ days |
| 5 | **Findings page** | The four research charts from `experiments/results` | 1½ days |
| 6 | **Your battles, Playground, Benchmarks, Recommender** | Restyle to the system. Benchmarks marked stale with a rerun prompt. Recommender loses the invented match score. Delete gets an undo toast instead of `window.confirm` | 2 days |
| 7 | **Quality pass** | Web-interface-guidelines review of every file, keyboard-only walkthrough, screen reader spot check, reduced motion, Lighthouse (aim for 90+ accessibility and performance), final screenshot set for the viva slides | 1 day |

**Total: about 12 working days.** If time is short, phases 1–4 (about 7 days) deliver the visible change: new look, a solid arena and a mobile-friendly leaderboard. Phase 5 is the most valuable for the viva itself.

## 8. Testing without burning quota

- Build and iterate with `npm run dev:mock`. It gives deterministic answers, and `[mock:429]` or `[mock:timeout]` in the prompt shows the error states. **Before using it, point `DATABASE_URL` at a local Postgres**, because mock mode still writes battle rows.
- Visual checks use the Playwright capture script from this audit. It replays a mocked battle, vote and judge in the browser, with every quota-spending call intercepted.
- One real-model smoke battle per phase at most (about 2 calls), not voted, so that real streaming speed and slow "thinking" models are seen.

## 9. Acceptance criteria

1. Every page works at 390 px with no hidden key data. On the leaderboard, rating and interval are visible on a phone.
2. Keyboard only: every action is reachable and focus is always visible. Voting works with A / T / B.
3. `prefers-reduced-motion` removes all non-essential motion, including the reveal animation.
4. No answer is ever clipped without a visible way to read the rest.
5. A slow model never leaves an empty panel without progress feedback.
6. The token file defines all colors, sizes, radii and the single shadow. Grep for hex colors outside it returns nothing.
7. The first JS chunk is under 250 KB; pages are lazy-loaded.
8. An examiner can understand the reveal, the leaderboard's uncertainty and the Findings page without explanation (test it on one friend who hasn't seen the app).

## 10. Open questions for you

1. **Direction A (light, "Sealed samples") or B (dark, "Night match")?** A is the recommendation.
2. Is the new **Findings** page wanted? It is the strongest viva asset, but it is new scope.
3. Are self-hosted Google fonts fine (Schibsted Grotesk and IBM Plex Mono, both open licensed)?
4. Can phase 1 change backend config (database pool settings, dev script)?
