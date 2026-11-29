"""
Visual regression capture for the UI. Costs nothing and writes nothing:

  * the battle stream is faked INSIDE the page (window.fetch override) with realistic timing:
    Sample A writes quickly, Sample B "thinks" for ~4 s first, like a reasoning model;
  * vote, judge, recommender, auth and history are answered by Playwright with fixtures;
  * read-only GETs (leaderboard, benchmark report, reference data) go to the real backend.

Usage (frontend dev server on :5173, backend on :3000):
    python -I e2e/capture.py <out-dir> [scenario ...]
Scenarios: arena (default), pages, edge, all
"""
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "e2e/out")
SCENARIOS = set(sys.argv[2:]) or {"arena"}
if "all" in SCENARIOS:
    SCENARIOS = {"arena", "pages", "edge"}
OUT.mkdir(parents=True, exist_ok=True)
BASE = "http://localhost:5173"
USER = {"id": 7, "name": "Arya", "email": "arya@example.com"}

ANSWER_A = """Recursion is when a function solves a problem by calling **itself** on a smaller piece of it.

Every recursive function needs a *base case* that stops the calls, or it would run forever.

```python
def countdown(n):
    if n == 0:          # base case
        print("Lift-off!")
        return
    print(n)
    countdown(n - 1)    # the function calls itself
```

Calling `countdown(3)` prints 3, 2, 1 and then *Lift-off!*."""
ANSWER_B = """Think of recursion like a set of Russian dolls: to open the biggest, you open the next one inside it, until you reach the smallest doll.

1. A recursive function **calls itself** with a simpler input.
2. It must have a **base case** that returns without calling itself.
3. Each call waits for the smaller call to finish, then combines the result.

```python
def factorial(n):
    return 1 if n <= 1 else n * factorial(n - 1)
```

`factorial(4)` becomes `4 × 3 × 2 × 1 = 24`."""

FAKE_STREAM = """
(() => {
  const A = %s, B = %s;
  const realFetch = window.fetch.bind(window);
  const enc = new TextEncoder();
  const sse = (event, data) => enc.encode(`event: ${event}\\ndata: ${JSON.stringify(data)}\\n\\n`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pieces = (t, n) => { const k = Math.ceil(t.length / n); return Array.from({ length: n }, (_, i) => t.slice(i * k, (i + 1) * k)).filter(Boolean); };
  window.__streamSpeed = 1;
  window.fetch = async (url, opts) => {
    const u = String(url);
    if (!/\\/battles(\\/\\d+\\/turn)?\\/stream/.test(u)) return realFetch(url, opts);
    const t0 = Date.now();
    const fail = String(opts?.body || '').includes('[fail]');
    const stream = new ReadableStream({
      async start(c) {
        c.enqueue(sse('init', {}));
        const sp = window.__streamSpeed;
        const runA = (async () => { await sleep(500 * sp); for (const p of pieces(A, 8)) { c.enqueue(sse('chunk_a', { text: p })); await sleep(180 * sp); } c.enqueue(sse('end_a', { ms: Date.now() - t0 })); })();
        if (fail) {
          await runA; await sleep(600);
          c.enqueue(sse('error', { message: 'All models are rate-limited right now. Please try again in about 30s.', kind: 'rate_limit', retryAfterSeconds: 30 }));
          c.close();
          return;
        }
        const runB = (async () => { await sleep(4200 * sp); for (const p of pieces(B, 8)) { c.enqueue(sse('chunk_b', { text: p })); await sleep(160 * sp); } c.enqueue(sse('end_b', { ms: Date.now() - t0 })); })();
        await Promise.all([runA, runB]);
        c.enqueue(sse('done', { battleId: 999, turns: [] }));
        c.close();
      },
    });
    return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  };
})();
""" % (json.dumps(ANSWER_A), json.dumps(ANSWER_B))

VOTE = {"battleId": 999, "winner": "A",
        "modelA": {"name": "Qwen 3.8 27B (Groq)", "modelId": "qwen/qwen3.8-27b", "provider": "groq", "lmarena": "Qwen3.8-27B"},
        "modelB": {"name": "Gemini 3.5 Flash (Google)", "modelId": "gemini-3.5-flash", "provider": "gemini", "lmarena": "Gemini 3.5 Flash (High)"}}
JUDGE = {"modelA": {"accuracy": 9, "formatting": 8, "logic": 9, "conciseness": 9, "overallScore": 8.75},
         "modelB": {"accuracy": 9, "formatting": 9, "logic": 8, "conciseness": 7, "overallScore": 8.25},
         "verdict": "A", "judgeModel": "Gemini Flash (judge)",
         "reasoning": "Both answers are correct. A is shorter and its example shows the base case explicitly; B's analogy is helpful but the factorial one-liner hides the base case."}
HISTORY = {"battles": [
    {"id": 101 + i, "prompt": p, "category": c, "createdAt": f"2026-11-2{i + 1}T10:0{i}:00Z", "winner": w,
     "votedAt": None if w is None else "2026-11-20T10:00:00Z", "turnsCount": 1 + (i % 2), "isVoted": w is not None,
     "modelA": {"name": "Qwen 3.8 27B (Groq)", "provider": "groq"} if w else {"name": "Model A", "provider": "Blind"},
     "modelB": {"name": "Gemma 4 26B A4B (Google)", "provider": "gemini"} if w else {"name": "Model B", "provider": "Blind"}}
    for i, (p, c, w) in enumerate([
        ("Write an efficient LRU cache in Python with O(1) operations", "Coding", "A"),
        ("Explain the Monty Hall problem to a 12-year-old", "Reasoning", "B"),
        ("A store has a 20% discount on a $150 jacket, then 8% tax. Final price?", "Math", "TIE"),
        ("Write the opening of a cyberpunk short story set in Mumbai", "Creative", None),
        ("Compare monoliths and microservices for a 5-person startup", "General", "A")])],
    "pagination": {"total": 5, "page": 1, "limit": 10, "totalPages": 1}}
STATS = {"totalBattles": 5, "votedBattles": 4, "unvotedBattles": 1, "votesDistribution": {"modelA": 2, "modelB": 1, "tie": 1},
         "favoriteCategory": "Coding", "categoriesBreakdown": {"Coding": 1, "Reasoning": 1, "Math": 1, "Creative": 1, "General": 1}}
DETAIL = {"id": 101, "prompt": HISTORY["battles"][0]["prompt"], "category": "Coding", "winner": "A", "isVoted": True,
          "createdAt": "2026-11-21T10:00:00Z", "votedAt": "2026-11-21T10:02:00Z",
          "turns": [{"turn": 1, "prompt": HISTORY["battles"][0]["prompt"], "responseA": ANSWER_A, "responseB": ANSWER_B}],
          "modelA": {"name": "Qwen 3.8 27B (Groq)", "provider": "groq"}, "modelB": {"name": "Gemma 4 26B A4B (Google)", "provider": "gemini"}}


REC = {"source": "llm", "domain": "Coding",
       "analysis": "Turning free-form emails into JSON needs strict format adherence more than creativity; speed matters less than getting every field right.",
       "primaryRecommendation": {"modelId": "qwen/qwen3.8-27b", "modelName": "Qwen 3.8 27B (Groq)", "badge": "Top Match", "matchScore": 93,
                                 "reasoning": "Strong at structured output and code, and served quickly on Groq.", "strengthsHighlight": ["JSON adherence", "Multilingual"],
                                 "tradeoff": "32K context: very long email threads need splitting."},
       "speedRecommendation": {"modelId": "openai/gpt-oss-20b", "modelName": "GPT-OSS 20B (Groq)", "badge": "Ultra-Low Latency", "reasoning": "Near-instant answers for high-volume triage."},
       "valueRecommendation": {"modelId": "gemini-3.5-flash-lite", "modelName": "Gemini 3.5 Flash Lite (Google)", "badge": "Best Value / Budget", "reasoning": "Free tier with a 1M-token context for long threads."},
       "keyEngineeringTip": "Use temperature 0 and give the JSON schema in the prompt."}


def ok(data):
    return json.dumps({"statusCode": 200, "success": True, "message": "fixture", "data": data})


def router(route, guest=False):
    r = route.request
    u = r.url.split("/api/v1")[-1]
    m = r.method
    if guest and u.startswith("/auth/login"):
        return route.fulfill(status=401, content_type="application/json", body=json.dumps({"statusCode": 401, "success": False, "message": "Invalid user credentials"}))
    if guest and "/auth/" in u:
        g = {"id": 9, "name": "Arena Guest", "email": "guest_abc@arena.local", "isGuest": True}
        return route.fulfill(status=200, content_type="application/json", body=ok({"user": g, "token": "fixture", **g}))
    if m == "POST" and u.startswith("/leaderboard/recommend"):
        return route.fulfill(status=200, content_type="application/json", body=ok(REC))
    if "/auth/" in u:
        return route.fulfill(status=200, content_type="application/json", body=ok({"user": USER, "token": "fixture", **USER}))
    if m == "POST" and "/vote" in u:
        return route.fulfill(status=200, content_type="application/json", body=ok(VOTE))
    if m == "POST" and u.startswith("/evaluations/judge"):
        time.sleep(0.6)
        return route.fulfill(status=200, content_type="application/json", body=ok(JUDGE))
    if u.startswith("/battles/stats"):
        return route.fulfill(status=200, content_type="application/json", body=ok(STATS))
    if m == "GET" and u.startswith("/battles/"):
        return route.fulfill(status=200, content_type="application/json", body=ok(DETAIL))
    if m == "GET" and u.startswith("/battles"):
        return route.fulfill(status=200, content_type="application/json", body=ok(HISTORY))
    if m != "GET":
        # Anything else that would write or spend quota (recommender, benchmark run, delete…)
        return route.fulfill(status=200, content_type="application/json", body=ok({}))
    return route.continue_()


errors, shots = [], []


def touch(w):
    return {"has_touch": True, "is_mobile": True} if w < 500 else {}


def new_page(browser, w, h, guest=False, **ctx_opts):
    ctx = browser.new_context(viewport={"width": w, "height": h}, **ctx_opts)
    ctx.add_init_script(FAKE_STREAM)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{w}px: {str(e)[:200]}"))
    page.on("console", lambda msg: errors.append(f"{w}px console: {msg.text[:160]}") if msg.type == "error" else None)
    page.route("http://localhost:3000/**", lambda route: router(route, guest))
    return ctx, page


def shot(page, name, full=True):
    page.wait_for_timeout(350)
    vw = page.viewport_size["width"]
    over = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    if vw < 500:
        check(f"no sideways scroll: {name}", over <= 0)
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=full)
    shots.append(name)


def arena(browser, w, h, tag):
    ctx, page = new_page(browser, w, h, **touch(w))
    page.goto(f"{BASE}/", wait_until="networkidle")
    shot(page, f"{tag}-arena-01-composer", full=False)
    if w < 500:
        page.get_by_role("button", name="Coding").click()
        bg = lambda n: page.get_by_role("button", name=n, exact=True).evaluate("e => getComputedStyle(e).backgroundColor")
        page.get_by_role("button", name="Coding", exact=True).tap()
        check("touch: tapped topic (Coding) looks selected, General does not", bg("Coding") != bg("General"))
        page.get_by_role("button", name="General", exact=True).tap()
        pill = page.locator("[class*=example]").first
        check("touch: example pills are at least 44px tall", pill.bounding_box()["height"] >= 43.5)
    page.get_by_role("button", name="Coding").click()
    page.get_by_label("Your prompt").fill("Explain recursion to a beginner in three short sentences, with one tiny Python example.")
    page.get_by_role("button", name="Start battle").click()
    page.wait_for_timeout(1900)
    shot(page, f"{tag}-arena-02-A-writing-B-thinking", full=False)
    page.wait_for_timeout(2000)
    dots = page.evaluate("""() => document.querySelectorAll('[class*=liveDot]').length""")
    check(f"{tag}: a live dot shows while a side is still working", dots >= 1)
    shot(page, f"{tag}-arena-02b-still-thinking", full=False)
    page.wait_for_selector("text=Which answer is better?", timeout=20000)
    page.evaluate("window.scrollTo(0, 0)")
    dock = page.evaluate("""() => { const d = document.querySelector('[role=group][aria-label="Your vote"]').closest('[class*=dockWrap]'); const r = d.getBoundingClientRect(); return {pos: getComputedStyle(d).position, bottom: Math.round(r.bottom), vh: innerHeight, doc: document.documentElement.scrollHeight} }""")
    check(f"{tag}: vote bar is sticky and inside the viewport ({dock})", dock["pos"] == "sticky" and dock["bottom"] <= dock["vh"])
    shot(page, f"{tag}-arena-03-both-done", full=True)
    page.keyboard.press("a")
    page.wait_for_selector("text=You preferred", timeout=10000)
    page.wait_for_timeout(2000)
    names = page.evaluate("""() => [...document.querySelectorAll('[class*=revealName]')].filter(e => e.offsetParent).map(e => { const c = getComputedStyle(e); return [e.textContent.trim(), c.opacity, c.clipPath, e.getAnimations().map(a => a.playState).join(',')] })""")
    check(f"{tag}: both revealed names are fully drawn", names and all(n[1] == '1' and '100%' not in n[2] for n in names))
    shot(page, f"{tag}-arena-04-revealed", full=False)
    # The judge runs by itself after the vote and shows inside the result card.
    page.wait_for_selector("text=Scored by", timeout=10000)
    in_view = page.evaluate("""() => { const r = document.querySelector('#judge-title').getBoundingClientRect(); return r.top < innerHeight * 1.6 }""")
    check(f"{tag}: judge verdict sits near the top, right under the reveal", in_view)
    page.evaluate("window.scrollTo(0, 0)")
    shot(page, f"{tag}-arena-05-judge", full=True)
    ctx.close()


def pages(browser, w, h, tag):
    ctx, page = new_page(browser, w, h)
    for path, name, wait in [
        ("/leaderboard", "leaderboard", "table"),
        ("/battles", "battles", "text=LRU cache"),
        ("/findings", "findings", "h1"),
        ("/tools/playground", "playground", "h1"),
        ("/tools/benchmarks", "benchmarks", "h1"),
        ("/tools/recommender", "recommender", "h1"),
    ]:
        page.goto(f"{BASE}{path}", wait_until="networkidle")
        try:
            page.wait_for_selector(wait, timeout=45000)
        except Exception as e:  # keep going; the screenshot shows what went wrong
            errors.append(f"{name}: {str(e).splitlines()[0][:120]}")
        shot(page, f"{tag}-{name}")
    ctx.close()


checks = []


def check(name, ok_):
    checks.append(("PASS" if ok_ else "FAIL", name))


def battle_ready(page, prompt="Explain recursion briefly."):
    page.goto(f"{BASE}/", wait_until="networkidle")
    page.evaluate("window.__streamSpeed = 0.2")
    page.get_by_label("Your prompt").fill(prompt)
    page.get_by_role("button", name="Start battle").click()
    page.wait_for_selector("text=Which answer is better?", timeout=15000)


def edge(browser):
    # 1. Wrong password: the dialog must stay open and show the error.
    ctx, page = new_page(browser, 1440, 900, guest=True)
    page.goto(f"{BASE}/", wait_until="networkidle")
    page.get_by_role("button", name="Sign in").first.click()
    page.get_by_label("Email").fill("arya@example.com")
    page.get_by_label("Password").fill("wrong-password")
    page.locator("dialog button[type=submit]").click()
    page.wait_for_timeout(800)
    check("wrong password keeps the dialog open with the error",
          page.locator("dialog[open]").count() == 1 and page.get_by_text("Invalid user credentials").count() >= 1)
    shot(page, "edge-01-wrong-password", full=False)
    ctx.close()

    # 2. Stream fails after A finished: B stopped, inline notice with retry, voting closed.
    ctx, page = new_page(browser, 1440, 900)
    page.goto(f"{BASE}/", wait_until="networkidle")
    page.get_by_label("Your prompt").fill("Explain recursion [fail]")
    page.get_by_role("button", name="Start battle").click()
    page.wait_for_selector("text=Try again", timeout=15000)
    page.wait_for_timeout(400)
    check("failed stream shows Stopped, a retry button and a closed vote bar",
          page.get_by_text("Stopped").count() >= 1 and page.get_by_role("button", name="A is better").is_disabled())
    shot(page, "edge-02-stream-error", full=False)
    ctx.close()

    # 3. Follow-up round, then keyboard focus along the vote bar.
    ctx, page = new_page(browser, 1440, 900)
    battle_ready(page)
    page.get_by_label("Ask both models a follow-up before voting").fill("Now show it as a table.")
    page.get_by_role("button", name="Send to both").click()
    page.wait_for_selector("text=Round 2", timeout=10000)
    page.wait_for_selector("text=Which answer is better?", timeout=15000)
    check("follow-up adds Round 2 and reopens voting", page.get_by_text("Round 2").count() == 1)
    shot(page, "edge-03-follow-up", full=True)
    page.get_by_role("button", name="A is better").focus()
    page.keyboard.press("Tab")
    check("Tab moves focus along the vote bar", "Tie" in page.evaluate("document.activeElement.textContent"))
    shot(page, "edge-04-keyboard-focus", full=False)
    ctx.close()

    # 4. Reduced motion: both names appear at once on vote (no staged reveal).
    ctx, page = new_page(browser, 1440, 900, reduced_motion="reduce")
    battle_ready(page)
    page.keyboard.press("b")
    page.wait_for_selector("text=You preferred", timeout=5000)
    page.wait_for_timeout(100)
    heads = page.locator("article header").all_inner_texts()
    check("reduced motion reveals both names at once", len(heads) >= 2 and all(("Qwen" in h) or ("Gemini" in h) for h in heads[:2]))
    ctx.close()

    # 5. Recommender result renders (LLM shape), without the invented match score.
    ctx, page = new_page(browser, 1440, 900)
    page.goto(f"{BASE}/tools/recommender", wait_until="networkidle")
    page.get_by_label("Your task").fill("Turn messy customer emails into structured JSON")
    page.get_by_role("button", name="Recommend a model").click()
    page.wait_for_selector("text=Best fit", timeout=10000)
    check("recommender shows the pick and hides the match score",
          page.get_by_text("Qwen 3.8 27B (Groq)").count() >= 1 and page.get_by_text("93% match").count() == 0)
    shot(page, "edge-05-recommender", full=True)
    ctx.close()


with sync_playwright() as p:
    browser = p.chromium.launch()
    for w, h, tag in [(1440, 900, "desktop"), (390, 844, "mobile")]:
        if "arena" in SCENARIOS:
            arena(browser, w, h, tag)
        if "pages" in SCENARIOS:
            pages(browser, w, h, tag)
    if "edge" in SCENARIOS:
        edge(browser)
    browser.close()

print(f"{len(shots)} screenshots -> {OUT}")
for status, name in checks:
    print(f"{status}  {name}")
print("errors:", "\n  ".join(errors) if errors else "none")
