// eval-arranger.mjs - does grouping cards with the exact arranger instead of the greedy one make Master stronger?
//   node training/eval-arranger.mjs --seeds 3000
import { MASTER_AI_WEIGHTS } from './sim.mjs';
import { Pool, summarize, defaultThreads } from './pool.mjs';
const getArg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const nSeeds = +getArg('seeds', 1500), threads = +getArg('threads', defaultThreads());
const seeds = Array.from({ length: nSeeds }, (_, i) => 60000000 + i);
const pool = new Pool(threads);
const t0 = Date.now();
const r = await pool.match({ candidate: { ...MASTER_AI_WEIGHTS, arranger: 'best' }, baseline: { ...MASTER_AI_WEIGHTS, arranger: 'greedy' }, seeds, players: 3, hiddenJoker: true });
await pool.close();
const s = summarize(r.edges);
console.log(`Master (exact arranger) vs Master (greedy arranger): ${r.deals} deals, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`  edge: ${s.mean.toFixed(2)} coins per deal (95% range ${s.lo.toFixed(2)} to ${s.hi.toFixed(2)}), wins ${(100 * r.wins / r.deals).toFixed(1)}%`);
