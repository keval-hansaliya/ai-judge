"""
Captures the current UI for a design audit. Zero API quota, zero database writes:
every request that would generate text, vote, judge, recommend or write is answered here
with realistic fake data. Read-only GETs (leaderboard, benchmark report) go to the real backend.
"""
import json, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
USER = {"id": 7, "name": "Arya", "email": "arya@example.com", "isGuest": False}

RESP_A = """Here's a clean way to think about it.

## Binary search in Python

```python
def binary_search(items: list[int], target: int) -> int:
    lo, hi = 0, len(items) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if items[mid] == target:
            return mid
        if items[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1
```

**Complexity:** O(log n) time, O(1) space.

- Works only on **sorted** input
- Returns `-1` when the target is missing
"""
RESP_B = """Binary search repeatedly halves the search interval.

1. Start with the whole list.
2. Compare the middle element with the target.
3. Discard the half that cannot contain it.

```python
import bisect

def binary_search(a, x):
    i = bisect.bisect_left(a, x)
    return i if i < len(a) and a[i] == x else -1
```

Using `bisect` from the standard library is usually faster and less error-prone than writing the loop yourself. Edge cases: an empty list returns -1 immediately.
"""

def sse(events):
    return "".join(f"event: {e}\ndata: {json.dumps(d)}\n\n" for e, d in events)

def chunks(text, n=6):
    step = max(1, len(text) // n)
    return [text[i:i + step] for i in range(0, len(text), step)]

def stream_body():
    ev = [("init", {"prompt": "x", "category": "Coding", "aiMode": "live"})]
    for a, b in zip(chunks(RESP_A), chunks(RESP_B)):
        ev += [("chunk_a", {"text": a}), ("chunk_b", {"text": b})]
    ev.append(("done", {"battleId": 999, "turns": [{"turn": 1, "prompt": "x", "responseA": RESP_A, "responseB": RESP_B}]}))
    return sse(ev)

VOTE = {"battleId": 999, "winner": "A",
        "modelA": {"name": "Qwen 3.8 27B (Groq)", "oldElo": 1012, "newElo": 1028},
        "modelB": {"name": "Gemma 4 26B A4B (Google)", "oldElo": 1004, "newElo": 988}}
JUDGE = {"modelA": {"accuracy": 9, "formatting": 9, "logic": 9, "conciseness": 8, "overallScore": 8.75},
         "modelB": {"accuracy": 8, "formatting": 7, "logic": 8, "conciseness": 9, "overallScore": 8.0},
         "verdict": "A", "reasoning": "Response A gives a complete, typed implementation with complexity analysis; B is correct but thinner on explanation.",
         "judgeModel": "Gemini Flash (judge)"}
REC = {"domain": "Coding", "analysis": "Structured extraction from messy emails needs strict JSON adherence and good instruction following; latency matters less than accuracy.",
       "primaryRecommendation": {"modelId": "qwen/qwen3.8-27b", "modelName": "Qwen 3.8 27B (Groq)", "provider": "groq", "badge": "Top Match", "matchScore": 92,
                                 "reasoning": "Strong code and structured-output performance with fast Groq serving.", "strengthsHighlight": ["JSON adherence", "Multilingual"], "tradeoff": "32K context limit."},
       "speedRecommendation": {"modelId": "openai/gpt-oss-20b", "modelName": "GPT-OSS 20B (Groq)", "badge": "Ultra-Low Latency", "reasoning": "Near-instant tokens on Groq LPUs."},
       "valueRecommendation": {"modelId": "gemini-3.5-flash-lite", "modelName": "Gemini 3.5 Flash Lite (Google)", "badge": "Best Value / Budget", "reasoning": "Free tier with a 1M context window."},
       "keyEngineeringTip": "Use temperature 0 and a JSON schema in the system prompt."}
HIST = {"battles": [
    {"id": 101 + i, "prompt": p, "category": c, "createdAt": "2026-11-2%dT10:0%d:00Z" % (i % 8 + 1, i), "winner": w, "votedAt": None if w is None else "2026-11-20T10:00:00Z",
     "turnsCount": 1 + (i % 2), "isVoted": w is not None,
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

def ok(data):
    return json.dumps({"statusCode": 200, "success": True, "message": "stub", "data": data})

def router(route):
    r = route.request; u = r.url.split("/api/v1")[-1]; m = r.method
    if u.startswith("/auth/"):
        return route.fulfill(status=200, content_type="application/json", body=ok({"user": USER, "token": "stub", **USER}))
    if m == "POST" and u.startswith("/battles/stream"):
        time.sleep(0.4)
        return route.fulfill(status=200, content_type="text/event-stream", body=stream_body())
    if m == "POST" and "/vote" in u:
        return route.fulfill(status=200, content_type="application/json", body=ok(VOTE))
    if m == "POST" and u.startswith("/evaluations/judge"):
        return route.fulfill(status=200, content_type="application/json", body=ok(JUDGE))
    if m == "POST" and u.startswith("/leaderboard/recommend"):
        return route.fulfill(status=200, content_type="application/json", body=ok(REC))
    if u.startswith("/battles/stats"):
        return route.fulfill(status=200, content_type="application/json", body=ok(STATS))
    if m == "GET" and u.startswith("/battles"):
        return route.fulfill(status=200, content_type="application/json", body=ok(HIST))
    if m != "GET":
        return route.fulfill(status=200, content_type="application/json", body=ok({}))
    route.continue_()

shots, errors = [], []
def shot(page, name, full=True):
    page.wait_for_timeout(700)
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=full); shots.append(name)

def nav(page, label):
    page.get_by_role("button", name=label).first.click(); page.wait_for_timeout(1200)

with sync_playwright() as p:
    b = p.chromium.launch()
    for vw, vh, tag in [(1440, 900, "desktop"), (390, 844, "mobile")]:
        ctx = b.new_context(viewport={"width": vw, "height": vh}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"{tag}: {str(e)[:150]}"))
        page.route("http://localhost:3000/**", router)
        page.goto("http://localhost:5173/", wait_until="networkidle")
        shot(page, f"{tag}-01-arena-empty")
        if tag == "desktop":
            page.get_by_role("button", name="Coding").first.click()
            page.locator("textarea").first.fill("Implement binary search in Python and explain its complexity.")
            shot(page, f"{tag}-02-arena-prompt-filled", full=False)
            page.locator("button[type=submit]").first.click()
            page.wait_for_timeout(2500)
            shot(page, f"{tag}-03-arena-responses")
            page.keyboard.press("a"); page.wait_for_timeout(1500)
            if not page.get_by_text("AI evaluation").count():
                page.get_by_role("button", name="Model A").first.click(); page.wait_for_timeout(1500)
            shot(page, f"{tag}-04-arena-voted")
            try:
                page.get_by_text("AI evaluation").first.click(); page.wait_for_timeout(400)
                page.get_by_role("button", name="Run evaluation").click(); page.wait_for_timeout(1500)
                shot(page, f"{tag}-05-arena-judge")
            except Exception as e:
                errors.append(f"judge step: {str(e)[:120]}")
        nav(page, "Leaderboard"); page.wait_for_selector(".leaderboard-dense-table tbody tr", timeout=40000)
        shot(page, f"{tag}-06-leaderboard")
        if tag == "desktop":
            page.get_by_role("tab", name="Reference: LMArena").click(); shot(page, f"{tag}-07-reference")
        nav(page, "Benchmarks"); shot(page, f"{tag}-08-benchmarks")
        nav(page, "Model recommender"); shot(page, f"{tag}-09-recommender-empty")
        if tag == "desktop":
            page.locator("textarea").first.fill("Building an automated triage agent to parse unstructured emails into JSON")
            btns = page.locator("button:has-text('Recommend'), button:has-text('Find'), button:has-text('Match')")
            if btns.count():
                btns.first.click(); page.wait_for_timeout(1500); shot(page, f"{tag}-10-recommender-result")
        nav(page, "Your battles"); shot(page, f"{tag}-11-history")
        nav(page, "Playground"); shot(page, f"{tag}-12-playground")
        ctx.close()
    b.close()
print("captured:", len(shots)); print("\n".join(shots)); print("errors:", errors or "none")
