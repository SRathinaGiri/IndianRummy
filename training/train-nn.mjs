// train-nn.mjs - Stage 2: trains the value network by self-play (reinforcement learning).
//
//   node training/train-nn.mjs               run until stopped; resumes from the last checkpoint
//   node training/train-nn.mjs --hours 72
//   options: --threads 6 --deals 240 --steps 800 --batch 256 --lr 0.0005 --temperature 0.03
//            --bootstrap 4000 --buffer 200000 --bench-every 3 --bench-seeds 300
//
// 1. Bootstrap: watches Master play itself and learns what positions end up worth (supervised).
// 2. Self-play: the network plays (exploring a little) against itself and Master; every position it
//    chooses is labelled with how the deal really ended for it; the network trains on a rolling buffer.
// 3. Every few iterations it is benchmarked against Master on fixed deals; the best one is kept.
// Files in training/runs/stage2/: net-latest.json, net-best.json, state.json, progress.csv
import { writeFileSync, readFileSync, existsSync, mkdirSync, appendFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MLP } from './nn/net.mjs';
import { N_FEATURES } from './nn/features.mjs';
import { NNPool, defaultThreads, summarize } from './nn/nnpool.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1]] : null).filter(Boolean));
const opt = {
    hours: args.hours ? +args.hours : Infinity,
    threads: +(args.threads || defaultThreads()),
    deals: +(args.deals || 240),            // self-play deals per iteration
    steps: +(args.steps || 800),            // training mini-batches per iteration
    batch: +(args.batch || 256),
    lr: +(args.lr || 0.0005),
    temperature: +(args.temperature || 0.03),
    bootstrap: +(args.bootstrap || 4000),   // Master-vs-Master deals to learn from first
    buffer: +(args.buffer || 200000),
    benchEvery: +(args['bench-every'] || 3),
    benchSeeds: +(args['bench-seeds'] || 300),
    stockSamples: +(args['stock-samples'] || 4),
};
const here = dirname(fileURLToPath(import.meta.url));
const runDir = join(here, 'runs', 'stage2');
mkdirSync(runDir, { recursive: true });
const P = (f) => join(runDir, f);
const atomicWrite = (file, text) => { writeFileSync(file + '.tmp', text); renameSync(file + '.tmp', file); };
const BENCH_SEEDS = Array.from({ length: opt.benchSeeds }, (_, i) => 700000 + i); // fixed forever
const SIZES = [N_FEATURES, 128, 64, 1];

let state, net;
if (existsSync(P('state.json')) && existsSync(P('net-latest.json'))) {
    state = JSON.parse(readFileSync(P('state.json'), 'utf8'));
    net = MLP.fromJSON(JSON.parse(readFileSync(P('net-latest.json'), 'utf8')));
    console.log(`Resuming at iteration ${state.iteration + 1}; best vs Master so far: ${state.best ? state.best.edge.toFixed(2) : 'n/a'} coins/deal`);
} else {
    state = { iteration: 0, bootstrapped: false, best: null, samplesSeen: 0, startedAt: new Date().toISOString() };
    net = new MLP(SIZES, 2026);
    // Start as an exact copy of Master: the output is just -(Master's discard score) through the skip
    // path; the hidden layers start silent and learn corrections from experience.
    net.W[net.W.length - 1].fill(0);
    net.S[N_FEATURES - 4] = -0.5;
    writeFileSync(P('progress.csv'), 'iteration,time,phase,minutes,samples_total,train_loss,nn_win_pct_selfplay,bench_edge_vs_master,bench_lo,bench_hi,bench_win_pct,best_edge\n');
    console.log(`Stage 2: network ${SIZES.join('-')}, ${opt.threads} threads`);
}

// Rolling replay buffer (most recent positions).
const X = new Float32Array(opt.buffer * N_FEATURES);
const Y = new Float32Array(opt.buffer);
let size = 0, head = 0;
const addSamples = (parts) => {
    let added = 0;
    for (const p of parts) {
        const n = p.y.length;
        for (let i = 0; i < n; i++) {
            X.set(p.X.subarray(i * N_FEATURES, (i + 1) * N_FEATURES), head * N_FEATURES);
            Y[head] = p.y[i];
            head = (head + 1) % opt.buffer; size = Math.min(size + 1, opt.buffer); added++;
        }
    }
    return added;
};
let seedCounter = (state.iteration + 1) * 1000003;
const rand = () => { seedCounter = (seedCounter * 1103515245 + 12345) % 2147483648; return seedCounter / 2147483648; };
const train = (steps) => {
    let loss = 0;
    for (let s = 0; s < steps; s++) {
        const xb = [], yb = [];
        for (let k = 0; k < opt.batch; k++) {
            const i = Math.floor(rand() * size);
            xb.push(X.subarray(i * N_FEATURES, (i + 1) * N_FEATURES)); yb.push(Y[i]);
        }
        loss += net.trainBatch(xb, yb, opt.lr);
    }
    return loss / steps;
};

const pool = new NNPool(opt.threads);
let netVersion = 0;
const publish = () => pool.setNets({ cur: net.exportParams(), opp: (bestNet || net).exportParams() }, ++netVersion);
let bestNet = existsSync(P('net-best.json')) ? MLP.fromJSON(JSON.parse(readFileSync(P('net-best.json'), 'utf8'))) : null;
const tables = [['nn', 'nn', 'master'], ['nn', 'master', 'master'], ['nn', 'nn', 'nn'], ['nn', 'nn2', 'master']];

let stopping = false;
process.on('SIGINT', () => { if (stopping) process.exit(1); stopping = true; console.log('\nStopping after this iteration (Ctrl+C again to quit now; the last saved iteration is kept)...'); });
const started = Date.now();

const saveAll = () => {
    atomicWrite(P('net-latest.json'), JSON.stringify(net.toJSON()));
    atomicWrite(P('state.json'), JSON.stringify(state, null, 1));
};

while (!stopping && (Date.now() - started) / 3600000 < opt.hours) {
    const it = state.iteration + 1;
    const t0 = Date.now();
    let phase, loss, nnWinPct = '';
    publish();
    if (!state.bootstrapped || size === 0) {
        // Bootstrap (or refill the buffer after a restart) from Master-vs-Master deals.
        phase = state.bootstrapped ? 'refill' : 'bootstrap';
        const n = state.bootstrapped ? Math.round(opt.bootstrap / 4) : opt.bootstrap;
        console.log(`iteration ${it}: ${phase} - playing ${n} Master deals to learn from...`);
        const deals = Array.from({ length: n }, (_, i) => ({ seed: it * 100000 + i, seats: ['master', 'master', 'master'] }));
        const parts = await pool.generate({ deals, temperature: 0, stockSamples: opt.stockSamples, chunk: 20 });
        state.samplesSeen += addSamples(parts);
        loss = train(state.bootstrapped ? opt.steps : opt.steps * 6);
        state.bootstrapped = true;
    } else {
        phase = 'selfplay';
        const deals = Array.from({ length: opt.deals }, (_, i) => ({ seed: it * 100000 + i, seats: tables[i % tables.length] }));
        const parts = await pool.generate({ deals, temperature: opt.temperature, stockSamples: opt.stockSamples });
        state.samplesSeen += addSamples(parts);
        const nnSeats = parts.reduce((a, p) => a + p.nnSeats, 0), nnWins = parts.reduce((a, p) => a + p.nnWins, 0);
        nnWinPct = nnSeats ? (100 * nnWins / nnSeats).toFixed(1) : '';
        loss = train(opt.steps);
    }
    state.iteration = it;

    let bench = null;
    if (it % opt.benchEvery === 0 || it === 1) {
        publish();
        const r = await pool.match({ candidate: 'nn', opponent: 'master', seeds: BENCH_SEEDS, players: 3, stockSamples: opt.stockSamples });
        bench = { ...summarize(r.edges), winPct: 100 * r.wins / r.deals };
        if (!state.best || bench.mean > state.best.edge) {
            state.best = { edge: bench.mean, lo: bench.lo, hi: bench.hi, winPct: bench.winPct, iteration: it };
            bestNet = MLP.fromJSON(JSON.parse(JSON.stringify(net.toJSON())));
            atomicWrite(P('net-best.json'), JSON.stringify({ ...net.toJSON(), meta: { ...state.best, benchmarkDeals: r.deals, savedAt: new Date().toISOString() } }));
        }
    }
    saveAll();
    const mins = (Date.now() - t0) / 60000;
    appendFileSync(P('progress.csv'), [it, new Date().toISOString(), phase, mins.toFixed(2), state.samplesSeen, loss.toFixed(5), nnWinPct,
        bench ? bench.mean.toFixed(3) : '', bench ? bench.lo.toFixed(3) : '', bench ? bench.hi.toFixed(3) : '', bench ? bench.winPct.toFixed(2) : '',
        state.best ? state.best.edge.toFixed(3) : ''].join(',') + '\n');
    console.log(`iter ${it} ${phase}  ${mins.toFixed(1)} min  loss ${loss.toFixed(4)}  positions ${state.samplesSeen}` +
        (nnWinPct ? `  nn wins ${nnWinPct}%` : '') +
        (bench ? `  | vs Master ${bench.mean.toFixed(2)} coins/deal [${bench.lo.toFixed(2)}, ${bench.hi.toFixed(2)}], wins ${bench.winPct.toFixed(1)}%` : '') +
        (state.best ? `  | best ${state.best.edge.toFixed(2)} (iter ${state.best.iteration})` : ''));
}
await pool.close();
console.log('Stopped. Progress is saved; run the same command to continue.');
