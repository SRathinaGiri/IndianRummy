// tune.mjs - Stage 1: tunes the AI's scoring weights by self-play (cross-entropy method).
//
//   node training/tune.mjs                 run until stopped (Ctrl+C); resumes from the last checkpoint
//   node training/tune.mjs --hours 24      stop after 24 hours
//   options: --pop 16 --seeds 240 --players 3 --threads 6 --bench-every 5 --bench-seeds 1500
//   retune:  --from master --vs master --run stage1-v27 --sigma 0.2
//            start from the shipped Master weights and keep only changes that beat Master itself
//            (e.g. after a scoring change); results go to training/runs/<run>/.
//
// Every candidate set of weights plays "duplicate" deals against the shipped Hard AI: the same
// shuffled cards are replayed with the candidate in each seat, so only skill differs.
// Files written to training/runs/stage1/:
//   state.json     checkpoint (resume is automatic)
//   progress.csv   one line per generation (open in Excel / Power BI)
//   best-weights.json  the strongest set so far, measured on the fixed benchmark
import { writeFileSync, readFileSync, existsSync, mkdirSync, appendFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_AI_WEIGHTS, MASTER_AI_WEIGHTS, WEIGHT_KEYS, mulberry32 } from './sim.mjs';
import { Pool, summarize, defaultThreads } from './pool.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1]] : null).filter(Boolean));
const opt = {
    hours: args.hours ? +args.hours : Infinity,
    pop: +(args.pop || 16),
    seeds: +(args.seeds || 240),
    players: +(args.players || 3),
    threads: +(args.threads || defaultThreads()),
    benchEvery: +(args['bench-every'] || 5),
    benchSeeds: +(args['bench-seeds'] || 1500),
    elite: 0.25,
    from: args.from || 'hard',      // starting weights: 'hard' (shipped default) or 'master'
    vs: args.vs || 'hard',          // opponent and yardstick: 'hard' or 'master'
    run: args.run || 'stage1',
    sigma: +(args.sigma || 0.35),
};
const PICK = { hard: DEFAULT_AI_WEIGHTS, master: MASTER_AI_WEIGHTS };
const BASELINE = PICK[opt.vs];
if (!BASELINE || !PICK[opt.from]) throw new Error('--from and --vs must be hard or master');

const here = dirname(fileURLToPath(import.meta.url));
const runDir = join(here, 'runs', opt.run);
mkdirSync(runDir, { recursive: true });
const statePath = join(runDir, 'state.json');
const csvPath = join(runDir, 'progress.csv');
const bestPath = join(runDir, 'best-weights.json');

// Search space: each weight = default * exp(x). x starts at 0 (the shipped AI) with spread sigma.
const D = WEIGHT_KEYS.length;
const toWeights = (x) => Object.fromEntries(WEIGHT_KEYS.map((k, i) => [k, +(DEFAULT_AI_WEIGHTS[k] * Math.exp(x[i])).toFixed(3)]));
const BENCH_SEEDS = Array.from({ length: opt.benchSeeds }, (_, i) => 900000 + i); // fixed forever

let state;
if (existsSync(statePath)) {
    state = JSON.parse(readFileSync(statePath, 'utf8'));
    console.log(`Resuming at generation ${state.generation + 1} (best benchmark edge so far: ${state.best ? state.best.edge.toFixed(2) : 'n/a'} coins/deal)`);
} else {
    // x is relative to the Hard defaults, so starting from Master means x = log(master / default)
    const start = WEIGHT_KEYS.map(k => opt.from === 'master' ? Math.log(MASTER_AI_WEIGHTS[k] / DEFAULT_AI_WEIGHTS[k]) : 0);
    state = { generation: 0, mean: start, sigma: new Array(D).fill(opt.sigma), rngSeed: 12345, best: null, startedAt: new Date().toISOString() };
    // Starting from the yardstick itself: it scores 0 by definition, so only a real improvement is saved.
    if (opt.from === opt.vs) state.best = { edge: 0, lo: 0, hi: 0, winPct: null, generation: 0, weights: toWeights(start) };
    writeFileSync(csvPath, 'generation,time,elapsed_min,elite_edge,mean_sigma,bench_edge,bench_lo,bench_hi,bench_win_pct,best_edge\n');
    console.log(`Run '${opt.run}': start from ${opt.from}, measured against ${opt.vs}`);
    console.log(`Stage 1 tuner: ${D} weights, population ${opt.pop}, ${opt.seeds} seeds x ${opt.players} seats per candidate, ${opt.threads} threads`);
}

const saveState = () => {
    writeFileSync(statePath + '.tmp', JSON.stringify(state, null, 1));
    renameSync(statePath + '.tmp', statePath); // atomic: a power cut never leaves a half-written checkpoint
};

function gaussian(rand) {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const pool = new Pool(opt.threads);
const started = Date.now();
let stopping = false;
process.on('SIGINT', () => {
    if (stopping) process.exit(1);
    stopping = true;
    console.log('\nStopping after this generation (press Ctrl+C again to quit immediately)...');
});

while (!stopping && (Date.now() - started) / 3600000 < opt.hours) {
    const gen = state.generation + 1;
    const rand = mulberry32(state.rngSeed + gen * 7919);
    const t0 = Date.now();

    // 1. Sample candidates around the current mean (the mean itself is always included).
    const xs = [state.mean.slice()];
    while (xs.length < opt.pop) xs.push(state.mean.map((m, i) => m + state.sigma[i] * gaussian(rand)));

    // 2. Play every candidate on the same fresh seeds (common random numbers).
    const seeds = Array.from({ length: opt.seeds }, (_, i) => gen * 100000 + i);
    const scores = [];
    for (const x of xs) {
        const r = await pool.match({ candidate: toWeights(x), baseline: BASELINE, seeds, players: opt.players, hiddenJoker: true });
        scores.push(summarize(r.edges).mean);
    }

    // 3. Move the search toward the best quarter.
    const order = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
    const nElite = Math.max(2, Math.round(opt.pop * opt.elite));
    const elite = order.slice(0, nElite).map(([, i]) => xs[i]);
    // Step part of the way toward the elite average, so one lucky generation can't drag the search far.
    const newMean = state.mean.map((m, d) => 0.6 * (elite.reduce((a, x) => a + x[d], 0) / nElite) + 0.4 * m);
    const newSigma = state.mean.map((_, d) => {
        const v = elite.reduce((a, x) => a + (x[d] - newMean[d]) ** 2, 0) / nElite;
        return Math.min(0.6, Math.max(0.06, 0.85 * state.sigma[d] + 0.15 * Math.sqrt(v))); // shrinks slowly: card results are noisy
    });
    state.mean = newMean;
    state.sigma = newSigma;
    state.generation = gen;
    const eliteEdge = order.slice(0, nElite).reduce((a, [s]) => a + s, 0) / nElite;

    // 4. Every few generations, measure the current mean on the fixed benchmark.
    let bench = null;
    if (gen % opt.benchEvery === 0) {
        const r = await pool.match({ candidate: toWeights(state.mean), baseline: BASELINE, seeds: BENCH_SEEDS, players: opt.players, hiddenJoker: true });
        bench = { ...summarize(r.edges), winPct: 100 * r.wins / r.deals };
        if (!state.best || bench.mean > state.best.edge) {
            state.best = { edge: bench.mean, lo: bench.lo, hi: bench.hi, winPct: bench.winPct, generation: gen, weights: toWeights(state.mean) };
            writeFileSync(bestPath, JSON.stringify({
                note: 'Stage 1 tuned weights. edge = extra coins per deal vs the shipped Hard AI on the fixed benchmark (95% range lo..hi).',
                edge: +bench.mean.toFixed(3), lo: +bench.lo.toFixed(3), hi: +bench.hi.toFixed(3), winPct: +bench.winPct.toFixed(2),
                generation: gen, benchmarkDeals: r.deals, savedAt: new Date().toISOString(), weights: state.best.weights
            }, null, 2));
        }
    }
    saveState();

    const meanSigma = state.sigma.reduce((a, b) => a + b, 0) / D;
    const mins = (Date.now() - t0) / 60000;
    appendFileSync(csvPath, [gen, new Date().toISOString(), mins.toFixed(2), eliteEdge.toFixed(3), meanSigma.toFixed(3),
        bench ? bench.mean.toFixed(3) : '', bench ? bench.lo.toFixed(3) : '', bench ? bench.hi.toFixed(3) : '',
        bench ? bench.winPct.toFixed(2) : '', state.best ? state.best.edge.toFixed(3) : ''].join(',') + '\n');
    console.log(`gen ${gen}  ${mins.toFixed(1)} min  elite edge ${eliteEdge.toFixed(2)}  sigma ${meanSigma.toFixed(3)}` +
        (bench ? `  | benchmark ${bench.mean.toFixed(2)} coins/deal [${bench.lo.toFixed(2)}, ${bench.hi.toFixed(2)}], wins ${bench.winPct.toFixed(1)}%` : '') +
        (state.best ? `  | best ${state.best.edge.toFixed(2)} (gen ${state.best.generation})` : ''));
}

await pool.close();
console.log('Stopped. Progress is saved; run the same command to continue.');
