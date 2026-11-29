"""
Offline evaluation experiments for AI Judge Arena. No API calls, no model runs, no database.

  Experiment 1 - Rating methodology, on 57k real Chatbot Arena human votes
                 (lmarena-ai/arena-human-preference-55k, Apache-2.0)
    * the project's own online Elo (K=32, start 1000, rounded, same as elo.service.js)
    * order sensitivity: the same votes replayed in 100 random orders
    * Bradley-Terry (maximum likelihood) with 95% bootstrap confidence intervals
    * how many votes a ranking needs before it is trustworthy

  Experiment 2 - Is an LLM judge reliable? On MT-Bench expert judgments
                 (lmsys/mt_bench_human_judgments, CC-BY-4.0)
    * GPT-4-as-judge vs human experts, compared with human vs human agreement
    * Cohen's kappa
    * position bias (GPT-4 verdicts that flip when A and B are swapped)
    * verbosity bias (how often the longer answer is preferred)

Run from the repository root:
    python -I experiments/run_experiments.py
Writes experiments/results/results.json and experiments/results/summary.md
"""
import json
import math
import time
from itertools import combinations
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.stats import spearmanr

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "datasets"
OUT = ROOT / "results"
OUT.mkdir(exist_ok=True)
rng = np.random.default_rng(42)  # fixed seed: every number in the report is reproducible

MIN_BATTLES = 300        # models shown in ranking tables
N_SHUFFLES = 100
N_BOOTSTRAP = 100
SAMPLE_SIZES = [33, 100, 300, 1000, 3000, 10000, 30000]
N_SUBSAMPLES = 20


# ─── Experiment 1: ratings ───────────────────────────────────────────────────

def load_arena():
    df = pd.read_csv(DATA / "arena55k" / "train.csv",
                     usecols=["id", "model_a", "model_b", "winner_model_a", "winner_model_b", "winner_tie"])
    df["score_a"] = np.where(df.winner_model_a == 1, 1.0, np.where(df.winner_model_b == 1, 0.0, 0.5))
    return df[["model_a", "model_b", "score_a"]].reset_index(drop=True)


def online_elo(a_idx, b_idx, score_a, n_models, k=32, init=1000):
    """Exact port of backend/src/services/elo.service.js (including Math.round)."""
    r = np.full(n_models, float(init))
    for a, b, s in zip(a_idx, b_idx, score_a):
        ea = 1 / (1 + 10 ** ((r[b] - r[a]) / 400))
        eb = 1 / (1 + 10 ** ((r[a] - r[b]) / 400))
        ra = r[a] + k * (s - ea)
        rb = r[b] + k * ((1 - s) - eb)
        r[a] = math.floor(ra + 0.5)  # JS Math.round
        r[b] = math.floor(rb + 0.5)
    return r


def fit_bradley_terry(a_idx, b_idx, score_a, n_models):
    """
    Maximum-likelihood Bradley-Terry. A tie counts as half a win for each side.
    Returned on the Elo scale (400/ln10 per logit), mean 1000, so it reads like Elo.
    Models with no battles in the sample come back as NaN.
    """
    present = np.zeros(n_models, bool)
    present[a_idx] = True
    present[b_idx] = True
    ridge = 1e-4

    def nll(beta):
        d = beta[a_idx] - beta[b_idx]
        p = 1 / (1 + np.exp(-d))
        p = np.clip(p, 1e-12, 1 - 1e-12)
        loss = -(score_a * np.log(p) + (1 - score_a) * np.log(1 - p)).sum() + ridge * (beta ** 2).sum()
        g_d = p - score_a
        grad = np.bincount(a_idx, g_d, n_models) - np.bincount(b_idx, g_d, n_models) + 2 * ridge * beta
        return loss, grad

    res = minimize(nll, np.zeros(n_models), jac=True, method="L-BFGS-B")
    beta = res.x * 400 / math.log(10)
    beta[~present] = np.nan
    return beta - np.nanmean(beta) + 1000


def ranks_of(scores):
    """Rank 1 = best. NaN scores get NaN rank."""
    order = (-np.nan_to_num(scores, nan=-np.inf)).argsort(kind="stable")
    rank = np.empty(len(scores))
    rank[order] = np.arange(1, len(scores) + 1)
    rank[np.isnan(scores)] = np.nan
    return rank


def experiment_ratings():
    t0 = time.time()
    df = load_arena()
    models = sorted(set(df.model_a) | set(df.model_b))
    idx = {m: i for i, m in enumerate(models)}
    a = df.model_a.map(idx).to_numpy()
    b = df.model_b.map(idx).to_numpy()
    s = df.score_a.to_numpy()
    n = len(models)
    counts = np.bincount(a, minlength=n) + np.bincount(b, minlength=n)
    shown = np.where(counts >= MIN_BATTLES)[0]
    print(f"[ratings] {len(df)} votes, {n} models, {len(shown)} with >= {MIN_BATTLES} battles")

    # 1. Elo in file order, and in 100 random orders
    elo_file = online_elo(a, b, s, n)
    shuffle_ranks = []
    shuffle_elos = []
    for _ in range(N_SHUFFLES):
        p = rng.permutation(len(df))
        e = online_elo(a[p], b[p], s[p], n)
        shuffle_elos.append(e)
        shuffle_ranks.append(ranks_of(np.where(np.isin(np.arange(n), shown), e, np.nan)))
    shuffle_ranks = np.array(shuffle_ranks)
    shuffle_elos = np.array(shuffle_elos)
    print(f"[ratings] Elo shuffles done ({time.time() - t0:.0f}s)")

    # 2. Bradley-Terry + bootstrap CIs
    bt = fit_bradley_terry(a, b, s, n)
    boots = []
    boot_ranks = []
    for _ in range(N_BOOTSTRAP):
        p = rng.integers(0, len(df), len(df))
        sc = fit_bradley_terry(a[p], b[p], s[p], n)
        boots.append(sc)
        boot_ranks.append(ranks_of(np.where(np.isin(np.arange(n), shown), sc, np.nan)))
    boots = np.array(boots)
    boot_ranks = np.array(boot_ranks)
    print(f"[ratings] Bradley-Terry bootstrap done ({time.time() - t0:.0f}s)")

    bt_shown = np.where(np.isin(np.arange(n), shown), bt, np.nan)
    bt_rank = ranks_of(bt_shown)
    elo_rank = ranks_of(np.where(np.isin(np.arange(n), shown), elo_file, np.nan))

    table = []
    for i in sorted(shown, key=lambda i: bt_rank[i]):
        lo, hi = np.nanpercentile(boots[:, i], [2.5, 97.5])
        rlo, rhi = np.nanpercentile(boot_ranks[:, i], [2.5, 97.5])
        table.append({
            "model": models[i],
            "battles": int(counts[i]),
            "bt_score": round(float(bt[i]), 1),
            "bt_ci95": [round(float(lo), 1), round(float(hi), 1)],
            "bt_rank": int(bt_rank[i]),
            "bt_rank_ci95": [int(rlo), int(rhi)],
            "elo_file_order": int(elo_file[i]),
            "elo_rank_file_order": int(elo_rank[i]),
            "elo_shuffle_min": int(shuffle_elos[:, i].min()),
            "elo_shuffle_max": int(shuffle_elos[:, i].max()),
            "elo_rank_shuffle_best": int(np.nanpercentile(shuffle_ranks[:, i], 5)),
            "elo_rank_shuffle_worst": int(np.nanpercentile(shuffle_ranks[:, i], 95)),
            "elo_shuffle_p5": int(np.percentile(shuffle_elos[:, i], 5)),
            "elo_shuffle_p95": int(np.percentile(shuffle_elos[:, i], 95)),
        })

    rank_spread = [t["elo_rank_shuffle_worst"] - t["elo_rank_shuffle_best"] for t in table]
    elo_swing = [t["elo_shuffle_p95"] - t["elo_shuffle_p5"] for t in table]
    rho_elo_bt = spearmanr([t["elo_rank_file_order"] for t in table], [t["bt_rank"] for t in table]).statistic

    # 3. How many votes until the ranking is stable?
    ref = bt_shown
    sample_curve = []
    for size in SAMPLE_SIZES:
        rhos = []
        top5 = []
        for _ in range(N_SUBSAMPLES):
            p = rng.choice(len(df), size, replace=False)
            sc = fit_bradley_terry(a[p], b[p], s[p], n)
            m = ~np.isnan(sc) & ~np.isnan(ref)
            if m.sum() >= 3:
                rhos.append(spearmanr(sc[m], ref[m]).statistic)
            true_top = set(np.argsort(-np.nan_to_num(ref, nan=-np.inf))[:5])
            got_top = set(np.argsort(-np.nan_to_num(np.where(np.isin(np.arange(n), shown), sc, np.nan), nan=-np.inf))[:5])
            top5.append(len(true_top & got_top) / 5)
        sample_curve.append({
            "votes": size,
            "spearman_vs_full_mean": round(float(np.mean(rhos)), 3),
            "spearman_vs_full_min": round(float(np.min(rhos)), 3),
            "top5_overlap_mean": round(float(np.mean(top5)), 2),
        })
        print(f"[ratings] sample size {size}: spearman {np.mean(rhos):.3f}, top-5 overlap {np.mean(top5):.2f}")

    # 4. Same curve for an arena the size of this project's: the 11 most-battled models only
    top11 = np.argsort(-counts)[:11]
    m11 = np.isin(a, top11) & np.isin(b, top11)
    a11, b11, s11 = a[m11], b[m11], s[m11]
    ref11 = fit_bradley_terry(a11, b11, s11, n)
    curve11 = []
    for size in [33, 100, 200, 500, 1000, 2000, 5000]:
        rhos, top3 = [], []
        for _ in range(N_SUBSAMPLES):
            p = rng.choice(len(a11), size, replace=False)
            sc = fit_bradley_terry(a11[p], b11[p], s11[p], n)
            m = ~np.isnan(sc) & ~np.isnan(ref11)
            rhos.append(spearmanr(sc[m], ref11[m]).statistic)
            top3.append(len(set(top11[np.argsort(-ref11[top11])][:3]) & set(top11[np.argsort(-np.nan_to_num(sc[top11], nan=-np.inf))][:3])) / 3)
        curve11.append({"votes": size, "spearman_vs_full_mean": round(float(np.mean(rhos)), 3),
                        "spearman_vs_full_min": round(float(np.min(rhos)), 3),
                        "top3_overlap_mean": round(float(np.mean(top3)), 2)})
        print(f"[ratings] 11-model arena, {size} votes: spearman {np.mean(rhos):.3f}")

    return {
        "dataset": "lmarena-ai/arena-human-preference-55k (Apache-2.0)",
        "eleven_model_arena": {"models": [models[i] for i in top11], "votes_available": int(m11.sum()),
                               "sample_size_curve": curve11},
        "votes": int(len(df)),
        "models_total": n,
        "models_shown": len(shown),
        "min_battles_shown": MIN_BATTLES,
        "tie_rate": round(float((s == 0.5).mean()), 3),
        "position_a_win_rate_excl_ties": round(float((s[s != 0.5] == 1).mean()), 3),
        "elo_order_sensitivity": {
            "shuffles": N_SHUFFLES,
            "median_rank_spread": float(np.median(rank_spread)),
            "max_rank_spread": int(max(rank_spread)),
            "median_elo_swing_points": float(np.median(elo_swing)),
            "max_elo_swing_points": int(max(elo_swing)),
        },
        "spearman_elo_vs_bradley_terry": round(float(rho_elo_bt), 3),
        "bootstrap_resamples": N_BOOTSTRAP,
        "sample_size_curve": sample_curve,
        "ranking": table,
    }


# ─── Experiment 2: LLM-as-judge reliability ──────────────────────────────────

def norm(w):
    return {"model_a": "A", "model_b": "B"}.get(w, "TIE")  # "tie" and "tie (inconsistent)" -> TIE


def answer_len(conv, turn):
    answers = [m["content"] for m in conv if m["role"] == "assistant"]
    return len(answers[turn - 1]) if len(answers) >= turn else 0


def kappa(x, y, labels=("A", "B", "TIE")):
    x = np.asarray(x)
    y = np.asarray(y)
    po = (x == y).mean()
    pe = sum((x == l).mean() * (y == l).mean() for l in labels)
    return (po - pe) / (1 - pe)


def agreement(pairs):
    """pairs: list of (verdict1, verdict2). Same two numbers as the MT-Bench paper reports."""
    x = np.array([p[0] for p in pairs])
    y = np.array([p[1] for p in pairs])
    no_tie = (x != "TIE") & (y != "TIE")
    return {
        "n_pairs": int(len(x)),
        "agreement_with_ties": round(float((x == y).mean()), 3),
        "n_pairs_without_ties": int(no_tie.sum()),
        "agreement_without_ties": round(float((x[no_tie] == y[no_tie]).mean()), 3),
        "cohens_kappa": round(float(kappa(x, y)), 3),
    }


def experiment_judge():
    h = pd.read_parquet(DATA / "mtbench" / "human.parquet")
    g = pd.read_parquet(DATA / "mtbench" / "gpt4_pair.parquet")

    # Put every row in a canonical orientation (alphabetical model order) so the two files line up.
    def canon(df):
        rows = []
        for r in df.itertuples():
            v = norm(r.winner)
            la, lb = answer_len(r.conversation_a, r.turn), answer_len(r.conversation_b, r.turn)
            ma, mb = r.model_a, r.model_b
            if ma > mb:
                ma, mb, la, lb = mb, ma, lb, la
                v = {"A": "B", "B": "A"}.get(v, v)
            rows.append({"key": (r.question_id, ma, mb, r.turn), "judge": r.judge, "v": v,
                         "len_a": la, "len_b": lb, "raw": r.winner})
        return pd.DataFrame(rows)

    hc = canon(h)
    gc = canon(g)
    gpt = dict(zip(gc.key, gc.v))

    # GPT-4 vs each human vote on the same item
    gh_pairs = [(gpt[k], v) for k, v in zip(hc.key, hc.v) if k in gpt]
    # Human vs human: every pair of different experts who judged the same item
    hh_pairs = []
    for _, grp in hc.groupby("key"):
        vs = grp.v.tolist()
        for i, j in combinations(range(len(vs)), 2):
            hh_pairs.append((vs[i], vs[j]))

    # Position bias: MT-Bench ran GPT-4 in both orders; a flip is stored as "tie (inconsistent)"
    inconsistent = int((g.winner == "tie (inconsistent)").sum())

    # Verbosity bias: among decisive verdicts where answer lengths differ, how often is the longer one picked?
    def longer_rate(df):
        d = df[(df.v != "TIE") & (df.len_a != df.len_b)]
        picked_longer = ((d.v == "A") & (d.len_a > d.len_b)) | ((d.v == "B") & (d.len_b > d.len_a))
        return {"n": int(len(d)), "picked_longer_rate": round(float(picked_longer.mean()), 3)}

    return {
        "dataset": "lmsys/mt_bench_human_judgments (CC-BY-4.0), paper arXiv:2306.05685",
        "human_votes": int(len(h)),
        "human_judges": int(h.judge.nunique()),
        "gpt4_verdicts": int(len(g)),
        "models": sorted(set(h.model_a) | set(h.model_b)),
        "gpt4_vs_human": agreement(gh_pairs),
        "human_vs_human": agreement(hh_pairs),
        "random_baseline": {"agreement_with_ties": 0.333, "agreement_without_ties": 0.5, "cohens_kappa": 0.0},
        "position_bias": {
            "gpt4_verdicts_judged_in_both_orders": int(len(g)),
            "flipped_when_order_swapped": inconsistent,
            "flip_rate": round(inconsistent / len(g), 3),
        },
        "verbosity_bias": {"gpt4": longer_rate(gc), "humans": longer_rate(hc)},
    }


# ─── Report ──────────────────────────────────────────────────────────────────

def pct(x):
    return f"{x * 100:.1f}%"


def write_summary(r):
    e1, e2 = r["ratings"], r["judge"]
    o = e1["elo_order_sensitivity"]
    lines = [
        "# Offline evaluation results",
        "",
        "Generated by `experiments/run_experiments.py` (seed 42, no API calls). Raw numbers: `results.json`.",
        "",
        "## Experiment 1: rating methodology on real Arena votes",
        f"Dataset: {e1['dataset']}. {e1['votes']:,} human votes, {e1['models_total']} models "
        f"({e1['models_shown']} with at least {e1['min_battles_shown']} battles are ranked below). "
        f"Tie rate {pct(e1['tie_rate'])}. Slot A wins {pct(e1['position_a_win_rate_excl_ties'])} of decisive votes.",
        "",
        "**Online Elo depends on vote order.** The same votes replayed in "
        f"{o['shuffles']} random orders moved a model's rank by a median of {o['median_rank_spread']:.0f} places "
        f"(widest {o['max_rank_spread']}) and its rating by a median of {o['median_elo_swing_points']:.0f} points "
        f"(widest {o['max_elo_swing_points']}), measured as the middle 90% of the 100 replays. Bradley-Terry does not depend on order. "
        f"Spearman correlation between Elo (file order) and Bradley-Terry rankings: {e1['spearman_elo_vs_bradley_terry']}.",
        "",
        "**How many votes are needed?** Bradley-Terry fitted on random subsets, compared with the full-data ranking:",
        "",
        "| Votes | Rank correlation (mean) | Worst of 20 draws | Top-5 overlap |",
        "|---:|---:|---:|---:|",
    ]
    for c in e1["sample_size_curve"]:
        lines.append(f"| {c['votes']:,} | {c['spearman_vs_full_mean']} | {c['spearman_vs_full_min']} | {pct(c['top5_overlap_mean'])} |")
    lines += [
        "",
        f"**Same question for an arena the size of this project (11 models).** Only battles among the 11 most-battled "
        f"models ({e1['eleven_model_arena']['votes_available']:,} votes):",
        "",
        "| Votes | Rank correlation (mean) | Worst of 20 draws | Top-3 overlap |",
        "|---:|---:|---:|---:|",
        *[f"| {c['votes']:,} | {c['spearman_vs_full_mean']} | {c['spearman_vs_full_min']} | {pct(c['top3_overlap_mean'])} |" for c in e1['eleven_model_arena']['sample_size_curve']],
        "",
        "**Top 15 by Bradley-Terry, with 95% bootstrap intervals:**",
        "",
        "| # | Model | Battles | BT score (95% CI) | Rank range (95%) | Elo rank, middle 90% of shuffles |",
        "|---:|---|---:|---|---|---|",
    ]
    for t in e1["ranking"][:15]:
        lines.append(
            f"| {t['bt_rank']} | {t['model']} | {t['battles']:,} | {t['bt_score']:.0f} ({t['bt_ci95'][0]:.0f}–{t['bt_ci95'][1]:.0f}) "
            f"| {t['bt_rank_ci95'][0]}–{t['bt_rank_ci95'][1]} | {t['elo_rank_shuffle_best']}–{t['elo_rank_shuffle_worst']} |")
    gh, hh = e2["gpt4_vs_human"], e2["human_vs_human"]
    pb, vb = e2["position_bias"], e2["verbosity_bias"]
    lines += [
        "",
        "## Experiment 2: how reliable is an LLM judge?",
        f"Dataset: {e2['dataset']}. {e2['human_votes']:,} votes from {e2['human_judges']} expert judges and "
        f"{e2['gpt4_verdicts']:,} GPT-4 verdicts on the same answers ({', '.join(e2['models'])}).",
        "",
        "| Comparison | Pairs | Agreement (ties counted) | Agreement (no ties) | Cohen's κ |",
        "|---|---:|---:|---:|---:|",
        f"| GPT-4 vs human | {gh['n_pairs']:,} | {pct(gh['agreement_with_ties'])} | {pct(gh['agreement_without_ties'])} | {gh['cohens_kappa']} |",
        f"| Human vs human | {hh['n_pairs']:,} | {pct(hh['agreement_with_ties'])} | {pct(hh['agreement_without_ties'])} | {hh['cohens_kappa']} |",
        "| Random guessing | — | 33.3% | 50.0% | 0 |",
        "",
        f"**Position bias:** GPT-4 judged every pair in both orders. In {pb['flipped_when_order_swapped']} of "
        f"{pb['gpt4_verdicts_judged_in_both_orders']} cases ({pct(pb['flip_rate'])}) its verdict changed when A and B were swapped.",
        "",
        f"**Verbosity bias:** among decisive verdicts, GPT-4 picked the longer answer {pct(vb['gpt4']['picked_longer_rate'])} "
        f"of the time (n={vb['gpt4']['n']:,}); humans did {pct(vb['humans']['picked_longer_rate'])} (n={vb['humans']['n']:,}).",
        "",
    ]
    (OUT / "summary.md").write_text("\n".join(lines), encoding="utf-8")


# This arena's categories -> the matching LMArena leaderboard category.
LMARENA_CATEGORIES = {"General": "overall", "Coding": "coding", "Math": "math",
                      "Reasoning": "hard_prompts", "Creative": "creative_writing"}


def load_current_lmarena():
    """
    The latest official LMArena text leaderboard (lmarena-ai/leaderboard-dataset, CC-BY-4.0).
    These are LMArena's published ratings, not raw votes: used as a real-world reference.
    """
    f = DATA / "lmarena_leaderboard" / "text_latest.parquet"
    if not f.exists():
        print("[lmarena] text_latest.parquet not found, skipping current leaderboard")
        return None
    d = pd.read_parquet(f)
    d = d[d.category.isin(LMARENA_CATEGORIES.values())].drop_duplicates(["model_name", "category"])
    overall = d[d.category == "overall"].sort_values("rank")
    by_cat = {c: g.set_index("model_name") for c, g in d.groupby("category")}
    models = []
    for row in overall.itertuples():
        entry = {
            "name": row.model_name,
            "organization": row.organization,
            "license": row.license,
            "votes": int(row.vote_count),
            "categories": {},
        }
        for ours, theirs in LMARENA_CATEGORIES.items():
            g = by_cat.get(theirs)
            if g is not None and row.model_name in g.index:
                c = g.loc[row.model_name]
                entry["categories"][ours] = {
                    "rating": round(float(c["rating"])),
                    "ciLow": round(float(c["rating_lower"])),
                    "ciHigh": round(float(c["rating_upper"])),
                    "rank": int(c["rank"]),
                    "votes": int(c["vote_count"]),
                }
        models.append(entry)
    print(f"[lmarena] current leaderboard: {len(models)} models, published {overall.leaderboard_publish_date.max()}")
    return {
        "dataset": "lmarena-ai/leaderboard-dataset (text, latest)",
        "datasetUrl": "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset",
        "license": "CC-BY-4.0",
        "publishedAt": str(overall.leaderboard_publish_date.max())[:10],
        "categoryMap": LMARENA_CATEGORIES,
        "models": models,
    }


def write_reference_leaderboard(r):
    """Small aggregated file for the app's "Reference" leaderboard tab. Scores only, no response text."""
    e1, e2 = r["ratings"], r["judge"]
    ref = {
        "title": "Chatbot Arena reference leaderboard",
        "dataset": "lmarena-ai/arena-human-preference-55k",
        "datasetUrl": "https://huggingface.co/datasets/lmarena-ai/arena-human-preference-55k",
        "license": "Apache-2.0",
        "era": "Votes collected on Chatbot Arena in 2023 to early 2024; the models are from that period, not this arena's models.",
        "generatedAt": r["generated_at"],
        "votes": e1["votes"],
        "models": e1["models_total"],
        "method": f"Bradley-Terry (maximum likelihood), 95% bootstrap intervals from {e1['bootstrap_resamples']} resamples",
        "minBattles": e1["min_battles_shown"],
        "findings": {
            "eloMedianRankSpread": e1["elo_order_sensitivity"]["median_rank_spread"],
            "eloMedianRatingSwing": e1["elo_order_sensitivity"]["median_elo_swing_points"],
            "elevenModelCurve": e1["eleven_model_arena"]["sample_size_curve"],
            "judgeAgreementWithoutTies": e2["gpt4_vs_human"]["agreement_without_ties"],
            "humanAgreementWithoutTies": e2["human_vs_human"]["agreement_without_ties"],
            "judgePositionFlipRate": e2["position_bias"]["flip_rate"],
        },
        "ranking": [
            {k: t[k] for k in ("model", "battles", "bt_score", "bt_ci95", "bt_rank", "bt_rank_ci95",
                               "elo_rank_shuffle_best", "elo_rank_shuffle_worst")}
            for t in e1["ranking"]
        ],
    }
    current = load_current_lmarena()
    if current:
        ref["current"] = current
    target = ROOT.parent / "frontend" / "public" / "reference-leaderboard.json"
    target.write_text(json.dumps(ref, separators=(",", ":")), encoding="utf-8")
    print(f"Reference leaderboard -> {target}")


def write_findings(r):
    """Aggregated numbers for the app's Findings page (frontend/public/findings.json). No response text."""
    e1, e2 = r["ratings"], r["judge"]
    top = e1["ranking"][:12]
    findings = {
        "generatedAt": r["generated_at"],
        "orderSensitivity": {
            "dataset": e1["dataset"],
            "votes": e1["votes"],
            "shuffles": e1["elo_order_sensitivity"]["shuffles"],
            "medianRankSpread": e1["elo_order_sensitivity"]["median_rank_spread"],
            "models": [
                {"model": t["model"], "battles": t["battles"],
                 "btRank": t["bt_rank"], "btRankLow": t["bt_rank_ci95"][0], "btRankHigh": t["bt_rank_ci95"][1],
                 "eloRankLow": t["elo_rank_shuffle_best"], "eloRankHigh": t["elo_rank_shuffle_worst"]}
                for t in top
            ],
        },
        "votesNeeded": {
            "models": len(e1["eleven_model_arena"]["models"]),
            "votesAvailable": e1["eleven_model_arena"]["votes_available"],
            "subsamples": 20,
            "curve": [
                {"votes": c["votes"], "mean": c["spearman_vs_full_mean"], "worst": c["spearman_vs_full_min"], "top3": c["top3_overlap_mean"]}
                for c in e1["eleven_model_arena"]["sample_size_curve"]
            ],
        },
        "judge": {
            "dataset": e2["dataset"],
            "humanVotes": e2["human_votes"],
            "experts": e2["human_judges"],
            "gpt4Verdicts": e2["gpt4_verdicts"],
            "agreement": [
                {"pair": "GPT-4 judge vs human experts", "withoutTies": e2["gpt4_vs_human"]["agreement_without_ties"], "withTies": e2["gpt4_vs_human"]["agreement_with_ties"], "kappa": e2["gpt4_vs_human"]["cohens_kappa"], "n": e2["gpt4_vs_human"]["n_pairs"]},
                {"pair": "Human expert vs human expert", "withoutTies": e2["human_vs_human"]["agreement_without_ties"], "withTies": e2["human_vs_human"]["agreement_with_ties"], "kappa": e2["human_vs_human"]["cohens_kappa"], "n": e2["human_vs_human"]["n_pairs"]},
                {"pair": "Random guessing", "withoutTies": 0.5, "withTies": 0.333, "kappa": 0.0, "n": None},
            ],
            "flipRate": e2["position_bias"]["flip_rate"],
            "flipped": e2["position_bias"]["flipped_when_order_swapped"],
            "longerPicked": {"judge": e2["verbosity_bias"]["gpt4"]["picked_longer_rate"], "humans": e2["verbosity_bias"]["humans"]["picked_longer_rate"]},
        },
    }
    target = ROOT.parent / "frontend" / "public" / "findings.json"
    target.write_text(json.dumps(findings, separators=(",", ":")), encoding="utf-8")
    print(f"Findings -> {target}")


if __name__ == "__main__":
    t = time.time()
    results = {"generated_at": time.strftime("%Y-%m-%d %H:%M"), "seed": 42,
               "judge": experiment_judge()}
    print("[judge] done")
    results["ratings"] = experiment_ratings()
    (OUT / "results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    write_summary(results)
    write_reference_leaderboard(results)
    write_findings(results)
    print(f"Done in {time.time() - t:.0f}s -> {OUT}")
