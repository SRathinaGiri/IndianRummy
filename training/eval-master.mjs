// eval-master.mjs - a complete candidate Master (weights + network) against the shipped Master
// (weights + network) on duplicate deals: the candidate takes each seat in turn, every other seat is
// the shipped Master. Edge = candidate's coins minus the others' average, per deal.
//   node training/eval-master.mjs <weights.json> <network.json> --seeds 3000 [--offset 0] [--players 3]
import { readFileSync } from 'node:fs';
import { RummyGameLogic, MASTER_AI_WEIGHTS, MASTER_NEURAL_PARAMS, NeuroPolicy, mulberry32 } from './sim.mjs';

const args = process.argv.slice(2);
const getArg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const W = JSON.parse(readFileSync(args[0], 'utf8')).weights;
const P = JSON.parse(readFileSync(args[1], 'utf8')).params;
const nSeeds = +getArg('seeds', 1000), offset = +getArg('offset', 0), players = +getArg('players', 3);
if (!W || !Array.isArray(P)) throw new Error('expected {weights} and {params} files');

function play(seed, candSeat) {
    const real = Math.random; Math.random = mulberry32(seed);
    try {
        const g = new RummyGameLogic(Array.from({ length: players }, (_, i) => `P${i}`), { hiddenJoker: true, aiDifficulty: 'master' });
        g.players.forEach((p, i) => {
            p.isAi = true;
            const cand = i === candSeat;
            p.aiWeights = cand ? W : MASTER_AI_WEIGHTS;
            p.aiPolicy = cand ? new NeuroPolicy(P, W) : new NeuroPolicy(Array.from(MASTER_NEURAL_PARAMS), MASTER_AI_WEIGHTS);
        });
        for (let k = 0; k < 13; k++) g.players.forEach(p => p.addCards([g.deck.deal()])); g.grantInitialJokerReveal();
        g.turn_state = 'DRAW'; g.current_player_index = seed % players;
        for (let t = 0; t < 400; t++) {
            const r = g.executeAiTurn();
            if (r.declared) { const w = g.current_player_index; g.playerDiscardCard(r.discarded); g.endRound(w, null); return { coins: g.lastRoundResult.delta, winner: w }; }
            if (r.discarded) g.playerDiscardCard(r.discarded);
            g.nextTurn();
        }
        return { coins: new Array(players).fill(0), winner: null };
    } finally { Math.random = real; }
}

const edges = []; let wins = 0, deals = 0;
const t0 = Date.now();
for (let s = 0; s < nSeeds; s++) {
    const seed = 70000000 + offset + s; let e = 0;
    for (let seat = 0; seat < players; seat++) {
        const r = play(seed, seat);
        const others = r.coins.filter((_, i) => i !== seat);
        e += r.coins[seat] - others.reduce((a, b) => a + b, 0) / others.length;
        deals++; if (r.winner === seat) wins++;
    }
    edges.push(e / players);
}
const m = edges.reduce((a, b) => a + b, 0) / edges.length;
const sd = Math.sqrt(edges.reduce((a, b) => a + (b - m) ** 2, 0) / (edges.length - 1));
const half = 1.96 * sd / Math.sqrt(edges.length);
console.log(JSON.stringify({ deals, seeds: nSeeds, edge: +m.toFixed(3), lo: +(m - half).toFixed(3), hi: +(m + half).toFixed(3), winPct: +(100 * wins / deals).toFixed(2), sum: edges.reduce((a, b) => a + b, 0), sumSq: edges.reduce((a, b) => a + b * b, 0), secs: Math.round((Date.now() - t0) / 1000) }));
