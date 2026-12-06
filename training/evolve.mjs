// evolve.mjs - Stage 2: grows a small neural network on top of Master by evolution (neuroevolution).
//
//   node training/evolve.mjs              run until stopped; resumes from the last checkpoint
//   node training/evolve.mjs --hours 96
//   retrain after a rule change: --run stage2-v27 --start current   (begin from the shipped network)
//   options: --pairs 12 --seeds 160 --sigma 0.08 --lr 0.015 --threads 6 --bench-every 5 --bench-seeds 1200
//
// Method: OpenAI-style evolution strategies with mirrored sampling. Each generation makes 12 pairs of
// networks (current weights + noise, current weights - noise); every one plays the same duplicate deals
// against Master; the weights move in the direction of the better-scoring noise.
// The network starts at all zeros, i.e. exactly Master, so every gain is a gain over Master.
// Files in training/runs/stage2-neuro/: state.json, progress.csv, best-network.json
import { writeFileSync, readFileSync, existsSync, mkdirSync, appendFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { N_PARAMS, N_IN, N_HID, N_DRAW } from './neuro/neuro-policy.mjs';
import { NEPool, defaultThreads, summarize } from './neuro/nepool.mjs';
import { mulberry32, MASTER_NEURAL_PARAMS } from './sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1]] : null).filter(Boolean));
const opt = {
    hours: args.hours ? +args.hours : Infinity,
    pairs: +(args.pairs || 12),
    seeds: +(args.seeds || 160),
    sigma: +(args.sigma || 0.08),
    lr: +(args.lr || 0.015),
    threads: +(args.threads || defaultThreads()),
    benchEvery: +(args['bench-every'] || 5),
    benchSeeds: +(args['bench-seeds'] || 1200),
};
const here = dirname(fileURLToPath(import.meta.url));
const runDir = join(here, 'runs', args.run || 'stage2-neuro');
mkdirSync(runDir, { recursive: true });
const P = (f) => join(runDir, f);
const atomicWrite = (file, text) => { writeFileSync(file + '.tmp', text); renameSync(file + '.tmp', file); };
const BENCH_SEEDS = Array.from({ length: opt.benchSeeds }, (_, i) => 800000 + i); // fixed forever

let state;
if (existsSync(P('state.json'))) {
    state = JSON.parse(readFileSync(P('state.json'), 'utf8'));
    console.log(`Resuming at generation ${state.generation + 1}; best vs Master so far: ${state.best ? state.best.edge.toFixed(2) : 'n/a'} coins/deal`);
} else {
    // --start current: begin from the network the game ships (a warm start); default: all zeros (= Master)
    const theta0 = args.start === 'current' ? Array.from(MASTER_NEURAL_PARAMS) : new Array(N_PARAMS).fill(0);
    state = { generation: 0, theta: theta0, m: new Array(N_PARAMS).fill(0), v: new Array(N_PARAMS).fill(0), best: null, startedAt: new Date().toISOString() };
    writeFileSync(P('progress.csv'), 'generation,time,minutes,pair_spread,step_size,weight_norm,bench_edge_vs_master,bench_lo,bench_hi,bench_win_pct,best_edge\n');
    console.log(`Stage 2 neuroevolution: network ${N_IN}-${N_HID}-1 + ${N_DRAW} draw weights = ${N_PARAMS} weights; ${opt.pairs * 2} networks x ${opt.seeds} seeds x 3 seats per generation; ${opt.threads} threads`);
}

function gaussian(rand) { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

const pool = new NEPool(opt.threads);
let stopping = false;
process.on('SIGINT', () => { if (stopping) process.exit(1); stopping = true; console.log('\nStopping after this generation (Ctrl+C again to quit now; the last saved generation is kept)...'); });
const started = Date.now();

while (!stopping && (Date.now() - started) / 3600000 < opt.hours) {
    const gen = state.generation + 1;
    const t0 = Date.now();
    const rand = mulberry32(424242 + gen * 7919);
    const seeds = Array.from({ length: opt.seeds }, (_, i) => gen * 100000 + 7 + i);
    const theta = state.theta;

    // 1. Mirrored pairs of noisy networks; each plays the same duplicate deals.
    const noises = Array.from({ length: opt.pairs }, () => Array.from({ length: N_PARAMS }, () => gaussian(rand)));
    const jobs = [];
    for (const eps of noises) {
        jobs.push(pool.match(theta.map((t, i) => t + opt.sigma * eps[i]), seeds));
        jobs.push(pool.match(theta.map((t, i) => t - opt.sigma * eps[i]), seeds));
    }
    const results = await Promise.all(jobs);
    const fitness = results.map(r => summarize(r.edges).mean);

    // 2. Rank-based fitness (robust to lucky outliers), centred on zero.
    const order = fitness.map((f, i) => [f, i]).sort((a, b) => a[0] - b[0]);
    const ranks = new Array(fitness.length);
    order.forEach(([, i], r) => { ranks[i] = r / (fitness.length - 1) - 0.5; });

    // 3. Estimated uphill direction, then an Adam step.
    const grad = new Array(N_PARAMS).fill(0);
    noises.forEach((eps, k) => {
        const diff = ranks[2 * k] - ranks[2 * k + 1];
        for (let i = 0; i < N_PARAMS; i++) grad[i] += diff * eps[i];
    });
    const b1 = 0.9, b2 = 0.999, t = gen;
    let stepSq = 0;
    for (let i = 0; i < N_PARAMS; i++) {
        const g = grad[i] / (opt.pairs * opt.sigma) - 0.01 * theta[i]; // gentle pull back towards zero (= Master) against drifting on luck
        state.m[i] = b1 * state.m[i] + (1 - b1) * g;
        state.v[i] = b2 * state.v[i] + (1 - b2) * g * g;
        const step = opt.lr * (state.m[i] / (1 - b1 ** t)) / (Math.sqrt(state.v[i] / (1 - b2 ** t)) + 1e-8);
        theta[i] += step; stepSq += step * step;
    }
    state.generation = gen;
    const pairSpread = noises.reduce((a, _, k) => a + Math.abs(fitness[2 * k] - fitness[2 * k + 1]), 0) / opt.pairs;
    const norm = Math.sqrt(theta.reduce((a, x) => a + x * x, 0));

    // 4. Benchmark the current network against Master every few generations.
    let bench = null;
    if (gen % opt.benchEvery === 0) {
        const r = await pool.match(theta, BENCH_SEEDS);
        bench = { ...summarize(r.edges), winPct: 100 * r.wins / r.deals, deals: r.deals };
        if (!state.best || bench.mean > state.best.edge) {
            state.best = { edge: bench.mean, lo: bench.lo, hi: bench.hi, winPct: bench.winPct, generation: gen };
            atomicWrite(P('best-network.json'), JSON.stringify({
                note: 'Stage 2 neuroevolution network (correction on top of Master). edge = extra coins per deal vs Master on the fixed benchmark.',
                ...state.best, benchmarkDeals: r.deals, savedAt: new Date().toISOString(),
                layout: { N_IN, N_HID, N_DRAW, N_PARAMS }, params: theta.map(x => +x.toFixed(6))
            }, null, 1));
        }
    }
    atomicWrite(P('state.json'), JSON.stringify(state));

    const mins = (Date.now() - t0) / 60000;
    appendFileSync(P('progress.csv'), [gen, new Date().toISOString(), mins.toFixed(2), pairSpread.toFixed(3), Math.sqrt(stepSq).toFixed(4), norm.toFixed(3),
        bench ? bench.mean.toFixed(3) : '', bench ? bench.lo.toFixed(3) : '', bench ? bench.hi.toFixed(3) : '', bench ? bench.winPct.toFixed(2) : '',
        state.best ? state.best.edge.toFixed(3) : ''].join(',') + '\n');
    console.log(`gen ${gen}  ${mins.toFixed(1)} min  weights size ${norm.toFixed(2)}` +
        (bench ? `  | vs Master ${bench.mean.toFixed(2)} coins/deal [${bench.lo.toFixed(2)}, ${bench.hi.toFixed(2)}], wins ${bench.winPct.toFixed(1)}%` : '') +
        (state.best ? `  | best ${state.best.edge.toFixed(2)} (gen ${state.best.generation})` : ''));
}
await pool.close();
console.log('Stopped. Progress is saved; run the same command to continue.');
