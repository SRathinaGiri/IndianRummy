// eval.mjs - fixed benchmark: how many extra coins per deal a weight set earns against the shipped Hard AI.
//   node training/eval.mjs                                   (defaults vs defaults: should be about 0)
//   node training/eval.mjs training/runs/stage1/best-weights.json --seeds 3000
//   node training/eval.mjs training/runs/stage1/best-weights.json --fresh --seeds 5000   (unseen deals: the honest check)
import { readFileSync } from 'node:fs';
import { DEFAULT_AI_WEIGHTS, MASTER_AI_WEIGHTS } from './sim.mjs';
import { Pool, summarize, defaultThreads } from './pool.mjs';

const file = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null;
const getArg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const nSeeds = +getArg('seeds', 1500);
const players = +getArg('players', 3);
const threads = +getArg('threads', defaultThreads());

const candidate = file ? (JSON.parse(readFileSync(file, 'utf8')).weights || JSON.parse(readFileSync(file, 'utf8'))) : DEFAULT_AI_WEIGHTS;
// --fresh: deals the tuner has never seen (the honest final check); default: the tuner's fixed benchmark
const fresh = process.argv.includes('--fresh');
const seeds = Array.from({ length: nSeeds }, (_, i) => (fresh ? 50000000 : 900000) + +getArg('offset', 0) + i);
const pool = new Pool(threads);
const t0 = Date.now();
// --vs master: measure against the shipped Master weights instead of the Hard AI
const vsMaster = getArg('vs', 'hard') === 'master';
const baseline = vsMaster ? MASTER_AI_WEIGHTS : DEFAULT_AI_WEIGHTS;
const r = await pool.match({ candidate, baseline, seeds, players, hiddenJoker: true });
await pool.close();
const s = summarize(r.edges);
console.log(`${file || 'shipped Hard AI'} vs shipped ${vsMaster ? 'Master' : 'Hard AI'} on ${fresh ? 'FRESH' : 'benchmark'} deals: ${r.deals} deals, ${players} players, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`  edge: ${s.mean.toFixed(2)} coins per deal (95% range ${s.lo.toFixed(2)} to ${s.hi.toFixed(2)})`);
console.log(`  wins: ${(100 * r.wins / r.deals).toFixed(1)}% of deals (fair share ${(100 / players).toFixed(1)}%), joker-free wins: ${r.jokerFreeWins}, no-result deals: ${r.stalled}`);
console.log(s.lo > 0 ? '  => clearly stronger' : s.hi < 0 ? '  => clearly weaker' : '  => no clear difference yet (try more --seeds)');
