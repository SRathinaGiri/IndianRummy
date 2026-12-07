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

## Stage 2: neuroevolution (a small neural network grown by evolution)

A small network (18 inputs → 6 hidden → 1, plus 7 draw weights: 128 weights) sits on top of Master
and corrects its judgement. For each card Master would consider throwing:

    value = -(Master's score) / 100 + network(features of that card)

Inputs include things Master ignores: how far the deal has gone, cards left in the stock, what the next
player picked up, whether a joker-free (2×) win is still possible, and how active the opponents are.
All weights start at 0, so the untrained network is exactly Master (verified on 40/40 deals).

Training uses evolution strategies (as in OpenAI's 2017 work): each generation makes 12 pairs of
networks (weights + noise, weights − noise), plays them all on the same duplicate deals against Master,
and moves the weights towards the better-scoring noise. No back-propagation is needed.

| What | Command |
|---|---|
| Start or continue | `run-neuro.bat` (or `node training/evolve.mjs`) |
| Fixed time | `run-neuro.bat --hours 96` |
| Stop | `Ctrl+C` once (after the generation) or twice + `Y` (now; nothing saved is lost) |
| Honest check on unseen deals | `node training/eval-neuro.mjs training/runs/stage2-neuro/best-network.json --fresh --seeds 3000` |

Output in `training/runs/stage2-neuro/`: `progress.csv` (`bench_edge_vs_master` = extra coins per deal
over Master), `best-network.json` (the network to ship), `state.json` (checkpoint).

### Why not move-by-move reinforcement learning? (experiment, 1 December 2026)

`training/nn/` and `train-nn.mjs` contain a value network trained from individual moves (TD-Gammon
style) and a rollout ("imagine the rest of the deal") player. On this laptop both scored *below*
Master (−8.5 and about −10 coins per deal): a single discard is worth a coin or two, while one deal's
result swings by 50–100 coins, so lessons from single moves are mostly noise. Making them reliable needs
roughly 30–100× more simulation (a faster engine and/or many rented CPU cores). Judging whole
strategies over thousands of duplicate deals (Stages 1 and 2) avoids this.

## Stage 2 result (2 December 2026)

188 generations overnight (about 12 hours, i5-1135G7). Best network from generation 120, checked on 7,500
unseen deals against the weights-only Master: **+1.6 coins per deal** (95% range 0.7 to 2.5), 35.1% of
deals won at a 3-player table (fair share 33.3%). The fixed benchmark showed +2.9: the gap is the
"winner's curse" of picking the best of many noisy measurements. The network now drives the game's
**Master** opponents (`MASTER_NEURAL_PARAMS` in `app/rummy-logic.js`, version 2.2.0).

## v2.7 retune (December 2026): "every player earns 80 minus their points"

After the scoring changed, Master was retuned for it in two steps, each starting from the shipped Master:

| Step | Command | Result on unseen deals |
|---|---|---|
| Stage 1 weights | `node training/tune.mjs --from master --vs master --run stage1-v27 --sigma 0.2` | +1.05 coins/deal over the previous weights (18,000 deals) |
| Stage 2 network | `node training/evolve.mjs --run stage2-v27 --start current` (on the new weights) | best +1.50 on the benchmark (generation 410) |
| Complete new Master vs previous complete Master | `node training/eval-master.mjs <weights.json> <network.json> --seeds 2500` | **+1.29 coins/deal** (95% range 0.81 to 1.76, 15,900 deals); shipped (rounded) version re-checked: +0.89 (0.27 to 1.50, 9,000 deals) |

The results are in `training/results/`. `eval-master.mjs` gives exactly 0 when a Master plays itself, so the comparison has no seat bias.

## v2.7.6: hidden-joker "rank cover" experiment (not shipped)

Idea (from play): before the joker is seen, when throwing a high card, prefer one whose rank you still
hold, so that whichever rank is revealed as the joker, you are more likely to hold at least one.
Implemented as two optional weights in `NeuroPolicy.chooseDiscard`: `disc_hidCover` (no pure sequence yet)
and `disc_hidCoverPure` (pure sequence held, reveal imminent). Each adds a penalty, in discard-score
units, for throwing the last card of a rank. Absent or 0 means no effect (the shipped setting).

Measured against the shipped Master, duplicate deals, 3 players, 1,200 seeds = 3,600 deals each
(`eval-master.mjs --offset 5000`), edge in coins per deal with 95% range:

| disc_hidCover / disc_hidCoverPure | Edge | 95% range |
|---|---|---|
| 10 / 10 | +0.14 | −0.63 to +0.90 |
| 25 / 25 | −0.03 | −1.06 to +1.00 |
| 0 / 50 | −0.18 | −0.66 to +0.30 |
| 50 / 50 | −1.65 | −2.71 to −0.58 |
| −25 / −25 (opposite: keep pairs) | −1.33 | −2.29 to −0.38 |

No setting beat Master. Master already leans this way: with a paired and an unpaired high card to choose
from, it throws from the pair 38% of the time (48% once it holds a pure sequence), while shedding the
highest card 77% of the time, because under 80 − points scoring dumping points matters more than a
1-in-13 joker chance. Forcing the opposite (keeping pairs) clearly hurts.

Also in v2.7.6 the hidden-joker rule counts a pure sequence in the dealt 13 cards (`grantInitialJokerReveal`),
in the app and in `sim.mjs` / `eval-master.mjs`. The weights were not retrained for this; it affects both
sides equally and only moves the reveal one turn earlier.
