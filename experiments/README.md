# Offline evaluation experiments

Two experiments on public, real human-preference data. No API calls, no model runs, no database.
Results: [`results/summary.md`](results/summary.md) (readable) and `results/results.json` (all numbers).

| Experiment | Dataset | Question |
|---|---|---|
| 1. Rating methodology | [lmarena-ai/arena-human-preference-55k](https://huggingface.co/datasets/lmarena-ai/arena-human-preference-55k) (Apache-2.0), 57k Chatbot Arena votes | Is online Elo stable? How many votes does a ranking need? |
| 2. LLM-as-judge reliability | [lmsys/mt_bench_human_judgments](https://huggingface.co/datasets/lmsys/mt_bench_human_judgments) (CC-BY-4.0), 3.3k expert votes + GPT-4 verdicts | Does an LLM judge agree with humans? Is it biased by answer order or length? |

The model responses in these datasets remain subject to each model provider's terms; they are used here for analysis only and are not redistributed.

## Reproduce (about 1 minute, Python 3 with pandas, pyarrow, numpy, scipy)

```bash
mkdir -p experiments/datasets/arena55k experiments/datasets/mtbench
curl -L -o experiments/datasets/arena55k/train.csv https://huggingface.co/datasets/lmarena-ai/arena-human-preference-55k/resolve/main/train.csv
curl -L -o experiments/datasets/mtbench/human.parquet https://huggingface.co/datasets/lmsys/mt_bench_human_judgments/resolve/main/data/human-00000-of-00001-25f4910818759289.parquet
curl -L -o experiments/datasets/mtbench/gpt4_pair.parquet https://huggingface.co/datasets/lmsys/mt_bench_human_judgments/resolve/main/data/gpt4_pair-00000-of-00001-c0b431264a82ddc0.parquet
mkdir -p experiments/datasets/lmarena_leaderboard
curl -L -o experiments/datasets/lmarena_leaderboard/text_latest.parquet "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/refs%2Fconvert%2Fparquet/text/latest/0000.parquet"
python -I experiments/run_experiments.py
```

The last download is LMArena's current official text leaderboard ([lmarena-ai/leaderboard-dataset](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset), CC-BY-4.0). It holds published ratings, not votes, and is used as the real-world reference in the app: 10 of the arena's 11 models are listed on it.

The random seed is fixed (42), so every run gives the same numbers.
