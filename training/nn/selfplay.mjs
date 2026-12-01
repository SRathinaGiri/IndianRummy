// selfplay.mjs - plays deals with any mix of rule-based (Master/Hard) and network players and
// records, for every turn, the position the player chose to leave (its 13 cards + the card thrown).
// Each recorded position is later labelled with how that deal ended for that player.
import { RummyGameLogic, MASTER_AI_WEIGHTS, DEFAULT_AI_WEIGHTS, mulberry32 } from '../sim.mjs';
import { MLP } from './net.mjs';
import { NNPolicy } from './policy.mjs';
import { encode } from './features.mjs';

const nets = new Map(); // cache of networks by id inside this worker

export function setNet(id, net) { nets.set(id, net); }

export function getNet(id, params) {
    if (params) nets.set(id, MLP.fromParams(params));
    return nets.get(id);
}

/**
 * seats: e.g. ['nn', 'master', 'nn'] ('nn' uses netId, 'nn2' uses opponentNetId, 'master', 'hard')
 * returns { coins, winner, jokerFree, turns, samples: [{x, seat}], outcome: per-seat value targets }
 */
export function playMixedDeal({ seed, seats, netId, opponentNetId, temperature = 0, stockSamples = 4, record = false, maxTurns = 300, hiddenJoker = true }) {
    const realRandom = Math.random;
    const deckRandom = mulberry32(seed);
    const policyRandom = mulberry32(seed ^ 0x9E3779B9);
    Math.random = deckRandom;
    try {
        const n = seats.length;
        const game = new RummyGameLogic(Array.from({ length: n }, (_, i) => `P${i}`), { hiddenJoker, aiDifficulty: 'hard' });
        game.players.forEach((p, i) => {
            p.isAi = true;
            const kind = seats[i];
            if (kind === 'master') p.aiWeights = MASTER_AI_WEIGHTS;
            else if (kind === 'hard') p.aiWeights = DEFAULT_AI_WEIGHTS;
            else p.aiPolicy = new NNPolicy(getNet(kind === 'nn2' ? opponentNetId : netId), { temperature, stockSamples, rand: policyRandom });
        });
        for (let k = 0; k < 13; k++) game.players.forEach(p => p.addCards([game.deck.deal()]));
        game.turn_state = 'DRAW';
        game.current_player_index = seed % n;
        const samples = [];
        let winner = null, jokerFree = false, coins = new Array(n).fill(0), turns = 0;
        for (turns = 1; turns <= maxTurns; turns++) {
            const seat = game.current_player_index;
            const player = game.players[seat];
            const r = game.executeAiTurn();
            if (record && r.discarded) {
                const hand13 = [...player.hand, ...player.melds.flat()];
                if (hand13.length === 13) {
                    const pool = game._aiDiscardPool([...hand13, r.discarded], player);
                    const ctx = { pool, drawnCard: r.drawn };
                    samples.push({ x: encode(game, player, hand13, r.discarded, game._getPotentialDetails(hand13, player), ctx), seat });
                }
            }
            if (r.declared) {
                game.playerDiscardCard(r.discarded);
                game.endRound(seat, null);
                winner = seat; jokerFree = game.lastRoundResult.jokerFree; coins = game.lastRoundResult.delta.slice();
                break;
            }
            if (r.discarded) game.playerDiscardCard(r.discarded);
            game.nextTurn();
        }
        // Target for each seat: my coins minus the average opponent's, in hundreds of coins.
        const outcome = coins.map((c, i) => (c - (coins.reduce((a, b) => a + b, 0) - c) / (n - 1)) / 100);
        return { coins, winner, jokerFree, turns, samples, outcome };
    } finally {
        Math.random = realRandom;
    }
}
