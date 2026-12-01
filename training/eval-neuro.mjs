// eval-neuro.mjs - plays the evolved network against Master on fixed or unseen deals.
//   node training/eval-neuro.mjs                                       (best network, benchmark deals)
//   node training/eval-neuro.mjs training/runs/stage2-neuro/best-network.json --fresh --seeds 3000
import { readFileSync } from 'node:fs';
import { NEPool, defaultThreads, summarize } from './neuro/nepool.mjs';
const file = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'training/runs/stage2-neuro/best-network.json';
const getArg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fresh = process.argv.includes('--fresh');
const nSeeds = +getArg('seeds', 1200), threads = +getArg('threads', defaultThreads());
const params = JSON.parse(readFileSync(file, 'utf8')).params;
const pool = new NEPool(threads);
const t0 = Date.now();
const r = await pool.match(params, Array.from({ length: nSeeds }, (_, i) => (fresh ? 70000000 : 800000) + i));
await pool.close();
const s = summarize(r.edges);
console.log(`${file} vs Master on ${fresh ? 'FRESH' : 'benchmark'} deals: ${r.deals} deals, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`  edge: ${s.mean.toFixed(2)} coins per deal (95% range ${s.lo.toFixed(2)} to ${s.hi.toFixed(2)})`);
console.log(`  wins: ${(100 * r.wins / r.deals).toFixed(1)}% (fair share 33.3%), joker-free wins: ${r.jokerFreeWins}, no-result deals: ${r.stalled}`);
console.log(s.lo > 0 ? '  => clearly stronger than Master' : s.hi < 0 ? '  => weaker than Master' : '  => no clear difference yet (try more --seeds)');
