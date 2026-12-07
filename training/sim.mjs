// sim.mjs - plays complete deals between AI players, headless and reproducible.
// Each deal is driven by its own seed, so two weight sets can be compared on exactly the same cards.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { threadId } from 'node:worker_threads';

const here = dirname(fileURLToPath(import.meta.url));
const cacheDir = join(here, '.cache');
mkdirSync(cacheDir, { recursive: true });
// The game file is a browser ES module with a .js name; copy it to .mjs so Node loads it as a module.
const logicCopy = join(cacheDir, `rummy-logic-${process.pid}-${threadId}.mjs`);
copyFileSync(join(here, '..', 'app', 'rummy-logic.js'), logicCopy);
const { RummyGameLogic, DEFAULT_AI_WEIGHTS } = await import(pathToFileURL(logicCopy).href);
RummyGameLogic.AUTOMELD_CACHE_LIMIT = 300000;

export { DEFAULT_AI_WEIGHTS, RummyGameLogic };
const logic = await import(pathToFileURL(logicCopy).href);
export const { MASTER_AI_WEIGHTS, NeuroPolicy, N_IN, N_HID, N_DRAW, N_PARAMS, MASTER_NEURAL_PARAMS } = logic;
export const WEIGHT_KEYS = Object.keys(DEFAULT_AI_WEIGHTS);

export function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Play one deal. seatWeights[i] = weights object for seat i.
 * Returns { coins: number[], winner: seat|null, jokerFree, turns }.
 * A deal with no declaration within maxTurns ends with no coins for anyone.
 */
export function playDeal({ seed, seatWeights, hiddenJoker = true, maxTurns = 400, firstPlayer = 0 }) {
    const realRandom = Math.random;
    Math.random = mulberry32(seed);
    try {
        const n = seatWeights.length;
        const game = new RummyGameLogic(Array.from({ length: n }, (_, i) => `P${i}`), { hiddenJoker, aiDifficulty: 'hard' });
        game.players.forEach((p, i) => { p.isAi = true; p.aiWeights = seatWeights[i]; });
        for (let k = 0; k < 13; k++) game.players.forEach(p => p.addCards([game.deck.deal()])); game.grantInitialJokerReveal();
        game.turn_state = 'DRAW';
        game.current_player_index = firstPlayer % n;
        for (let turn = 1; turn <= maxTurns; turn++) {
            const r = game.executeAiTurn();
            if (r.declared) {
                const w = game.current_player_index;
                game.playerDiscardCard(r.discarded);
                game.endRound(w, null);
                const res = game.lastRoundResult;
                return { coins: res.delta.slice(), winner: w, jokerFree: res.jokerFree, turns: turn };
            }
            if (r.discarded) game.playerDiscardCard(r.discarded);
            game.nextTurn();
        }
        return { coins: new Array(n).fill(0), winner: null, jokerFree: false, turns: maxTurns };
    } finally {
        Math.random = realRandom;
    }
}

/**
 * "Duplicate" match: every seed is played once per seat with the candidate in that seat and the
 * baseline everywhere else, so luck of the cards cancels out.
 * Returns per-seed edges (candidate coins minus the average baseline player's coins).
 */
export function duplicateMatch({ candidate, baseline, seeds, players = 3, hiddenJoker = true }) {
    const edges = [];
    let wins = 0, deals = 0, jokerFreeWins = 0, stalled = 0;
    for (const seed of seeds) {
        let edge = 0;
        for (let seat = 0; seat < players; seat++) {
            const seatWeights = Array.from({ length: players }, (_, i) => (i === seat ? candidate : baseline));
            const r = playDeal({ seed, seatWeights, hiddenJoker, firstPlayer: seed % players });
            const others = r.coins.filter((_, i) => i !== seat);
            edge += r.coins[seat] - others.reduce((a, b) => a + b, 0) / others.length;
            deals++;
            if (r.winner === seat) { wins++; if (r.jokerFree) jokerFreeWins++; }
            if (r.winner === null) stalled++;
        }
        edges.push(edge / players);
    }
    return { edges, wins, deals, jokerFreeWins, stalled };
}
