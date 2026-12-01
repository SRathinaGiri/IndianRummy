// neuro-policy.mjs - Master plus a small neural network that corrects Master's judgement.
//
// Discard: for each card Master would consider, value = -(Master's score)/100 + net(features of that card).
//          The card with the highest value is thrown. With all weights 0 this is exactly Master.
// Draw:    take the open card if Master's pickup score + 10 x drawNet(features) reaches Master's threshold.
// The weights are not learned by back-propagation but grown by evolution (see evolve.mjs).
import { MASTER_AI_WEIGHTS } from '../sim.mjs';

export const N_IN = 18;      // discard-network inputs
export const N_HID = 6;      // hidden neurons (tanh)
export const N_DRAW = 7;     // draw-correction inputs (linear)
// Parameter layout: [W1 (N_IN*N_HID) | b1 (N_HID) | w2 (N_HID) | b2 (1) | wd (N_DRAW)]
export const N_PARAMS = N_IN * N_HID + N_HID + N_HID + 1 + N_DRAW;

const view = (player, extra = {}) => ({ hasSeenJoker: player.hasSeenJoker, aiWeights: MASTER_AI_WEIGHTS, ...extra });

function discardNet(p, x) {
    let out = p[N_IN * N_HID + 2 * N_HID];
    for (let h = 0; h < N_HID; h++) {
        let z = p[N_IN * N_HID + h];
        for (let i = 0; i < N_IN; i++) if (x[i] !== 0) z += p[i * N_HID + h] * x[i];
        out += p[N_IN * N_HID + N_HID + h] * Math.tanh(z);
    }
    return out;
}

function drawNet(p, x) {
    const o = N_IN * N_HID + 2 * N_HID + 1;
    let s = 0;
    for (let i = 0; i < N_DRAW; i++) s += p[o + i] * x[i];
    return s;
}

// Public-information summary of the opponents.
function opponentSignals(game, me) {
    const n = game.players.length;
    const next = (me + 1) % n;
    let maxPickups = 0;
    for (let i = 0; i < n; i++) if (i !== me) maxPickups = Math.max(maxPickups, (game.pickup_log[i] || []).length);
    return { next, nextLog: game.pickup_log[next] || [], maxPickups };
}

export class NeuroPolicy {
    constructor(params) { this.p = params; }

    decideDraw(game, player, top) {
        const hand = [...player.hand, ...player.melds.flat()];
        const v = view(player, { hand, melds: [] });
        const base = game._scoreDiscardPickup(top, v);
        const me = game.players.indexOf(player);
        const deadwood = game._getPotentialDetails(hand, player).deadwood.length;
        const x = [
            Math.min(1, game.discard_history.length / 60),           // how far the deal has gone
            game.stock_pile.length / 120,                            // stock left
            top.getPoints() / 10,                                    // value of the open card
            game._canCardCompleteMeld(top, [...hand, top], player, true) ? 1 : 0, // completes a pure sequence
            deadwood / 13,                                           // how unfinished my hand is
            opponentSignals(game, me).maxPickups / 6,                // how active opponents are
            1                                                        // constant
        ];
        return base + 10 * drawNet(this.p, x) >= MASTER_AI_WEIGHTS.pick_threshold ? 'discard' : 'stock';
    }

    chooseDiscard(game, player, cards, drawnCard, source) {
        const me = game.players.indexOf(player);
        const pool = game._aiDiscardPool(cards, player);
        const v = view(player);
        const { next, nextLog, maxPickups } = opponentSignals(game, me);
        const phase = Math.min(1, game.discard_history.length / 60);
        const stock = game.stock_pile.length / 120;
        const players = (game.players.length - 2) / 2;
        const jokers = cards.filter(c => game.isJoker(c, player)).length / 2;

        const options = [];
        for (const card of pool) {
            if (game.isJoker(card, player) && pool.length > 1) continue;
            if (source === 'discard' && card === drawnCard && pool.length > 1) continue;
            options.push({ card, score: game._discardScore(card, pool, v, drawnCard, next) });
        }
        if (!options.length) return pool[0];
        const minScore = Math.min(...options.map(o => o.score));

        let best = null, bestValue = -Infinity;
        for (const o of options) {
            const card = o.card;
            const hand13 = cards.filter(c => c !== card);
            const d = game._getPotentialDetails(hand13, player);
            const jokerInMeld = d.melds.some(m => m.some(c => game.isJoker(c, player)));
            const x = [
                (o.score - minScore) / 50,                                             // how much worse than Master's choice
                card.getPoints() / 10,
                card === drawnCard ? 1 : 0,
                Math.max(0, game._scoreNearMeldCards([card], pool, v)) / 20,           // how useful the card was
                Math.max(-1, Math.min(1, game._scoreDiscardRisk(card, next, v) / 20)), // risk of feeding the next player
                game.discard_history.filter(c => c.rank === card.rank).length / 3,
                nextLog.some(c => c.rank === card.rank) ? 1 : 0,
                nextLog.some(c => c.suit === card.suit && game._rankDistance(c.rank, card.rank) <= 2) ? 1 : 0,
                phase,
                stock,
                d.deadwoodPoints / 80,
                d.melds.length / 4,
                d.pureRunCount > 0 ? 1 : 0,
                d.runCount >= 2 ? 1 : 0,
                jokers,
                jokerInMeld ? 0 : 1,                                                   // joker-free (2x) still possible
                players,
                maxPickups / 6
            ];
            const value = -o.score / 100 + discardNet(this.p, x);
            if (value > bestValue || (value === bestValue && card.getPoints() > (best?.getPoints() || -1))) {
                bestValue = value; best = card;
            }
        }
        return best;
    }
}
