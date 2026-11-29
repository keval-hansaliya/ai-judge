# Visual checks

`capture.py` screenshots every page at 1440 px and 390 px. It needs the frontend dev server on :5173
and the backend on :3000, and it costs nothing:

- the battle stream is faked inside the page with realistic timing (Sample A writes at once,
  Sample B "thinks" for about 4 seconds first);
- vote, judge, sign-in and history requests are answered with fixtures;
- only read-only requests (leaderboard, benchmark report) reach the real backend.

```bash
pip install playwright && python -m playwright install chromium   # once
python -I e2e/capture.py e2e/out all        # or: arena | pages
```

`capture_legacy.py` is the script used to audit the old UI; kept for the before/after comparison.
