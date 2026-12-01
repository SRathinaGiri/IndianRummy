// policy.mjs - an AI player driven by the value network.
// For every card it could throw, it imagines the hand left over and asks the network how many coins
// that position is worth; it throws the card that leaves the best position. For the draw, it compares
// the open card with a few sampled stock draws.
import { encode, unseenCards } from './features.mjs';
import { MASTER_AI_WEIGHTS } from '../sim.mjs';

export class NNPolicy {
    /**
     * @param {MLP} net
     * @param {object} opts  temperature: 0 = always best move; >0 = explore (softmax over values)
     *                       stockSamples: how many stock draws to imagine
     *                       rand: random source for exploration/sampling (NOT the deck's)
     *                       record: optional (x, player) => void, called with the chosen position
     */
    constructor(net, { temperature = 0, stockSamples = 4, rand = Math.random, record = null, drawRule = 'master' } = {}) {
        this.net = net; this.temperature = temperature; this.stockSamples = stockSamples; this.drawRule = drawRule;
        this.rand = rand; this.record = record;
    }

    // Best (or sampled) discard among the 14 cards; returns { card, value, x }.
    _evaluate(game, player, cards, forbidden, choose, drawnCard = null) {
        const seen = new Map();
        const options = [];
        const pool = game._aiDiscardPool(cards, player); // same candidates as Master: leftover cards
        for (const card of pool) {
            if (card === forbidden) continue;
            if (game.isJoker(card, player) && pool.length > 1) continue; // never throw a joker
            const key = card.rank + card.suit;
            if (seen.has(key)) continue;
            seen.set(key, true);
            const hand13 = cards.filter(c => c !== card);
            const details = game._getPotentialDetails(hand13, player);
            const x = encode(game, player, hand13, card, details, { pool, drawnCard });
            options.push({ card, x, value: this.net.predict(x) });
        }
        if (!options.length) return { card: cards[0], value: 0, x: null };
        if (!choose || this.temperature <= 0) return options.reduce((a, b) => (b.value > a.value ? b : a));
        const m = Math.max(...options.map(o => o.value));
        const w = options.map(o => Math.exp((o.value - m) / this.temperature));
        let r = this.rand() * w.reduce((a, b) => a + b, 0);
        for (let i = 0; i < options.length; i++) { r -= w[i]; if (r <= 0) return options[i]; }
        return options[options.length - 1];
    }

    decideDraw(game, player, top) {
        const hand = [...player.hand, ...player.melds.flat()];
        if (this.drawRule === 'master') {
            // Master's tuned rule: take the open card only when it clearly helps (Stage 1's main lesson).
            const view = { hasSeenJoker: player.hasSeenJoker, aiWeights: MASTER_AI_WEIGHTS, hand, melds: [] };
            return game._scoreDiscardPickup(top, view) >= MASTER_AI_WEIGHTS.pick_threshold ? 'discard' : 'stock';
        }
        const withOpen = this._evaluate(game, player, [...hand, top], top, false).value;
        const pool = unseenCards(game, player, hand);
        let stock = 0;
        for (let k = 0; k < this.stockSamples; k++) {
            const t = pool[Math.floor(this.rand() * pool.length)];
            const fake = { ...t, getPoints() { return ['J', 'Q', 'K', 'A'].includes(this.rank) ? 10 : this.rank === 'JOKER' ? 0 : parseInt(this.rank, 10); }, toString() { return this.rank + this.suit; } };
            stock += this._evaluate(game, player, [...hand, fake], null, false).value;
        }
        stock /= this.stockSamples;
        if (this.temperature > 0) {
            const p = 1 / (1 + Math.exp(-(withOpen - stock) / this.temperature));
            return this.rand() < p ? 'discard' : 'stock';
        }
        return withOpen > stock ? 'discard' : 'stock';
    }

    chooseDiscard(game, player, cards, drawnCard, source) {
        const best = this._evaluate(game, player, cards, source === 'discard' ? drawnCard : null, true, drawnCard);
        if (this.record && best.x) this.record(best.x, player);
        return best.card;
    }
}
