# Indian Rummy AI training kit

Runs entirely offline on your PC with Node.js (18 or newer). No GPU needed.

## Stage 1: tune the Hard AI's weights

The Hard AI scores its choices with 29 weights (see `DEFAULT_AI_WEIGHTS` in `app/rummy-logic.js`).
The tuner plays thousands of deals against the shipped Hard AI and keeps moving the weights toward
whatever earns more gold coins.

| What | Command (in this folder) |
|---|---|
| Start or continue tuning | `run-tuner.bat` (or `node training/tune.mjs`) |
| Tune for a fixed time | `run-tuner.bat --hours 24` |
| Stop | `Ctrl+C` once: it finishes the current generation and saves |
| Check the best weights on the benchmark | `node training/eval.mjs training/runs/stage1/best-weights.json` |
| Honest final check on unseen deals | `node training/eval.mjs training/runs/stage1/best-weights.json --fresh --seeds 5000` |

It resumes automatically after a restart, a power cut or Ctrl+C. Run it with the laptop plugged in.

### Output (`training/runs/stage1/`)

- `progress.csv`: one row per generation. `bench_edge` = extra coins per deal against the shipped AI
  (0 = equal); `bench_lo` / `bench_hi` = its 95% range. Chart it in Excel or Power BI.
- `best-weights.json`: the strongest weights found so far.
- `state.json`: the checkpoint.

A weight set is genuinely stronger only when `--fresh` shows a range entirely above 0.

### How it works

- **Duplicate deals:** every deal is replayed once per seat with the candidate in that seat and the
  shipped AI elsewhere, on the same shuffled cards, so card luck cancels out.
- **Cross-entropy method:** each generation tries 16 weight sets around the current best guess, then
  moves toward the top quarter.
- **No cheating:** the AI sees only what a player at the table sees (its own cards, the discard pile,
  what others picked up).

Options: `--pop 16 --seeds 240 --players 3 --threads <CPU threads - 2> --bench-every 5 --bench-seeds 1500`.

## Stage 1 result (1 December 2026)

48 generations (about 3 hours on an i5-1135G7). Best weights from generation 45, checked on 9,000
unseen deals against Hard: **+14.1 coins per deal** (95% range 13.1 to 15.1), 46% of deals won in a
3-player table (fair share 33%). The biggest change: `pick_threshold` 7 → 24, i.e. take from the
discard pile only when the card clearly helps. Shipped in the game as the **Master** difficulty
(`MASTER_AI_WEIGHTS` in `app/rummy-logic.js`).
