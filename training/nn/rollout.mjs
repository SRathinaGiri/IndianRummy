// rollout.mjs - "imagine the rest of the deal": copies the game, reshuffles every card this player cannot
// see (opponents' hands and the stock) so it never peeks, then lets Master play all seats to the end.
// Averaging several such imagined deals tells which discard was really better.
import { RummyGameLogic, MASTER_AI_WEIGHTS, mulberry32 } from '../sim.mjs';

function shuffle(arr, rand) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
}

// A copy of `game` as seen by seat `me`, with all hidden cards reshuffled (a "determinization").
export function imaginedCopy(game, me, rand) {
    const g = Object.create(RummyGameLogic.prototype);
    Object.assign(g, game);
    g.discard_pile = [...game.discard_pile];
    g.discard_history = [...game.discard_history];
    g.pickup_log = Object.fromEntries(Object.entries(game.pickup_log).map(([k, v]) => [k, [...v]]));
    g.scores = [...game.scores];
    g.message = { text: '' };
    g.lastRoundResult = null;
    g.players = game.players.map(p => {
        const q = Object.create(Object.getPrototypeOf(p));
        Object.assign(q, p);
        q.hand = [...p.hand]; q.melds = p.melds.map(m => [...m]); q.selectedIndices = [];
        q.aiPolicy = null; q.aiWeights = MASTER_AI_WEIGHTS;
        return q;
    });
    g.deck = Object.create(Object.getPrototypeOf(game.deck));
    g.deck.cards = [...game.deck.cards];
    g.stock_pile = g.deck.cards;
    const hidden = [...g.stock_pile];
    const counts = [];
    g.players.forEach((q, i) => {
        if (i === me) return;
        const all = [...q.hand, ...q.melds.flat()];
        counts[i] = all.length;
        hidden.push(...all);
    });
    shuffle(hidden, rand);
    let pos = 0;
    g.players.forEach((q, i) => {
        if (i === me) return;
        q.hand = hidden.slice(pos, pos + counts[i]); q.melds = []; pos += counts[i];
    });
    g.deck.cards.length = 0;
    g.deck.cards.push(...hidden.slice(pos));
    return g;
}

/**
 * Average result for seat `me` of throwing each candidate, over `rollouts` imagined deals.
 * The same imagined deals are used for every candidate (fair comparison).
 * Returns [{ card, value }] with value in hundreds of coins (my coins minus the average opponent's).
 */
export function rolloutValues(game, me, cards14, candidates, { rollouts = 6, maxTurns = 90, seed = 1 } = {}) {
    const realRandom = Math.random;
    const results = candidates.map(card => ({ card, value: 0 }));
    try {
        for (let r = 0; r < rollouts; r++) {
            for (const res of results) {
                const rand = mulberry32(seed * 7919 + r * 104729);
                Math.random = mulberry32(seed * 31 + r * 17); // stock reshuffles inside the imagined deal
                const g = imaginedCopy(game, me, rand);
                const mine = g.players[me];
                mine.hand = cards14.filter(c => c !== res.card); mine.melds = [];
                g.autoMeld(mine);
                g.current_player_index = me;
                g.playerDiscardCard(res.card);
                g.turn_state = 'DRAW';
                g.nextTurn();
                let value = 0;
                for (let t = 0; t < maxTurns; t++) {
                    const step = g.executeAiTurn();
                    if (step.declared) {
                        const w = g.current_player_index;
                        g.playerDiscardCard(step.discarded);
                        g.endRound(w, null);
                        const coins = g.lastRoundResult.delta;
                        const n = coins.length;
                        value = (coins[me] - (coins.reduce((a, b) => a + b, 0) - coins[me]) / (n - 1)) / 100;
                        break;
                    }
                    if (step.discarded) g.playerDiscardCard(step.discarded);
                    g.nextTurn();
                }
                res.value += value / rollouts;
            }
        }
    } finally {
        Math.random = realRandom;
    }
    return results;
}

// A player that decides its discard by rollouts (slow; used to create training lessons and to test).
export class RolloutPolicy {
    constructor({ rollouts = 6, topK = 4, rand = Math.random, onLesson = null } = {}) {
        this.rollouts = rollouts; this.topK = topK; this.rand = rand; this.onLesson = onLesson;
    }
    decideDraw(game, player, top) {
        const hand = [...player.hand, ...player.melds.flat()];
        const view = { hasSeenJoker: player.hasSeenJoker, aiWeights: MASTER_AI_WEIGHTS, hand, melds: [] };
        return game._scoreDiscardPickup(top, view) >= MASTER_AI_WEIGHTS.pick_threshold ? 'discard' : 'stock';
    }
    chooseDiscard(game, player, cards, drawnCard, source) {
        const me = game.players.indexOf(player);
        const n = game.players.length;
        const view = { hasSeenJoker: player.hasSeenJoker, aiWeights: MASTER_AI_WEIGHTS };
        const pool = game._aiDiscardPool(cards, player);
        const seen = new Set();
        let cands = pool.filter(c => {
            if (source === 'discard' && c === drawnCard) return false;
            if (game.isJoker(c, player) && pool.length > 1) return false;
            const k = c.rank + c.suit; if (seen.has(k)) return false; seen.add(k); return true;
        });
        if (!cands.length) cands = [cards.find(c => c !== drawnCard) || cards[0]];
        // Only look ahead for Master's top few choices.
        const scored = cands.map(c => ({ c, s: game._discardScore(c, pool, view, drawnCard, (me + 1) % n) })).sort((a, b) => a.s - b.s);
        const top = scored.slice(0, this.topK).map(o => o.c);
        if (top.length === 1) return top[0];
        const values = rolloutValues(game, me, cards, top, { rollouts: this.rollouts, seed: Math.floor(this.rand() * 1e9) });
        if (this.onLesson) this.onLesson({ game, player, cards, pool, drawnCard, values });
        return values.reduce((a, b) => (b.value > a.value ? b : a)).card;
    }
}
