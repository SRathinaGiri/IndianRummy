// eval-nn.mjs - plays a saved network against Master (or Hard) on fixed or unseen deals.
//   node training/eval-nn.mjs                                  (training/runs/stage2/net-best.json vs Master)
//   node training/eval-nn.mjs path/to/net.json --fresh --seeds 2000 --opponent master|hard
import { readFileSync } from 'node:fs';
import { MLP } from './nn/net.mjs';
import { NNPool, defaultThreads, summarize } from './nn/nnpool.mjs';

const file = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'training/runs/stage2/net-best.json';
const getArg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fresh = process.argv.includes('--fresh');
const nSeeds = +getArg('seeds', 600), opponent = getArg('opponent', 'master'), threads = +getArg('threads', defaultThreads());
const net = MLP.fromJSON(JSON.parse(readFileSync(file, 'utf8')));
const pool = new NNPool(threads);
pool.setNets({ cur: net.exportParams(), opp: net.exportParams() }, 1);
const seeds = Array.from({ length: nSeeds }, (_, i) => (fresh ? 60000000 : 700000) + i);
const t0 = Date.now();
const r = await pool.match({ candidate: 'nn', opponent, seeds, players: 3 });
await pool.close();
const s = summarize(r.edges);
console.log(`${file} vs ${opponent} on ${fresh ? 'FRESH' : 'benchmark'} deals: ${r.deals} deals, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(`  edge: ${s.mean.toFixed(2)} coins per deal (95% range ${s.lo.toFixed(2)} to ${s.hi.toFixed(2)})`);
console.log(`  wins: ${(100 * r.wins / r.deals).toFixed(1)}% (fair share 33.3%), joker-free wins: ${r.jokerFreeWins}, no-result deals: ${r.stalled}`);
console.log(s.lo > 0 ? '  => clearly stronger' : s.hi < 0 ? '  => clearly weaker' : '  => no clear difference yet (try more --seeds)');
