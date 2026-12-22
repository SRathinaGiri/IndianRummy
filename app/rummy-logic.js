// rummy-logic.js - PART 1 of 7

class Card {
    constructor(suit, rank) {
        this.suit = suit; this.rank = rank;
        this.suit_symbols = {'Hearts': '♥', 'Diamonds': '♦', 'Clubs': '♣', 'Spades': '♠'};
    }
    toString() {
        if (this.rank === 'JOKER') return 'JOKER';
        return `${this.rank}${this.suit_symbols[this.suit] || '?'}`;
    }
    getPoints() {
        if (['J', 'Q', 'K', 'A'].includes(this.rank)) return 10;
        if (this.rank === 'JOKER') return 0;
        return parseInt(this.rank) || 0;
    }
}
class Deck {
    constructor(numDecks = 3) {
        this.cards = [];
        const suits = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
        const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
        for (let i = 0; i < numDecks; i++) {
            for (const suit of suits) {
                for (const rank of ranks) { this.cards.push(new Card(suit, rank)); }
            }
            this.cards.push(new Card('Joker', 'JOKER')); this.cards.push(new Card('Joker', 'JOKER'));
        }
        this.shuffle();
    }
    shuffle() {
        for (let i = this.cards.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
        }
    }
    deal() { return this.cards.pop() || null; }
}
export class Player {
    constructor(name, isAi = false) {
        this.name = name; this.isAi = isAi; this.hand = []; this.melds = [];
        this.selectedIndices = []; this.hasSeenJoker = false;
        this.canRevealJoker = false;
        this.ranks_order = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'JOKER'];
        this.suits_order = ['Hearts', 'Diamonds', 'Clubs', 'Spades', 'Joker'];
        this.lastDrawnCard = null;
        this.lastDiscardedCard = null;        
    }
    addCards(cards) { this.hand.push(...cards); }
    sortHand() {
        this.selectedIndices = [];
        const rankMap = new Map(this.ranks_order.map((r, i) => [r, i]));
        const suitMap = new Map(this.suits_order.map((s, i) => [s, i]));
        this.hand.sort((a, b) => (suitMap.get(a.suit) - suitMap.get(b.suit)) || (rankMap.get(a.rank) - rankMap.get(b.rank)));
    }
    resetForNewRound() {
        this.hand = [];
        this.melds = [];
        this.selectedIndices = [];
        this.hasSeenJoker = false;
        this.canRevealJoker = false;
        this.lastDrawnCard = null;
        this.lastDiscardedCard = null;        
    }
    toggleSelection(cardIndex) {
        const i = this.selectedIndices.indexOf(cardIndex);
        if (i > -1) { this.selectedIndices.splice(i, 1); } else { this.selectedIndices.push(cardIndex); }
    }
}

// AI scoring weights ("Hard" opponent). These are the values the game shipped with;
// the training kit (training/) tunes them by self-play and can save a stronger set.
export const DEFAULT_AI_WEIGHTS = Object.freeze({
    near_joker: 14, near_sameRank2: 9, near_sameRank1: 4, near_suited1: 5, near_suited2: 2, near_rankDiscarded: 3,
    pot_highDeadwoodSeen: 5, pot_valid: 120, pot_perMeld: 10, pot_perPure: 12, pot_twoRuns: 8,
    pick_completesPure: 18, pick_completesAny: 10, pick_sameRank2: 12, pick_sameRank1: 5, pick_suitedNeighbor: 4,
    pick_highCardPenalty: 3, pick_highCardBelow: 8, pick_threshold: 7,
    risk_sameRankAsPickup: 18, risk_adjacentToPickup: 16, risk_gap2Pickup: 8, risk_pickupRank: 5, risk_pickupSuit: 5,
    risk_rankDiscarded: 5, risk_highCard: 2,
    disc_keepDrawn: 4, disc_highDiscarded: 6, disc_nearMeldKeep: 1
});

// "Master" opponent: weights tuned by self-play (training/tune.mjs, Stage 1, generation 45).
// Checked on 9,000 unseen deals against Hard: +14.1 coins per deal (95% range 13.1 to 15.1),
// 46% of deals won in a 3-player table (fair share 33%). Main lesson: take from the
// discard pile only when the card clearly helps.
// v2.7 retune (6 Dec 2026), for "every player earns 80 minus their points": started from the previous
// Master and kept only what beat it; +1.05 coins per deal over the previous weights on 18,000 unseen deals.
export const MASTER_AI_WEIGHTS = Object.freeze({
    near_joker: 12.468, near_sameRank2: 6.659, near_sameRank1: 2.243, near_suited1: 5.226,
    near_suited2: 4.367, near_rankDiscarded: 1.464, pot_highDeadwoodSeen: 4.061, pot_valid: 176.463,
    pot_perMeld: 12.091, pot_perPure: 9.079, pot_twoRuns: 9.744, pick_completesPure: 22.711,
    pick_completesAny: 5.371, pick_sameRank2: 8.292, pick_sameRank1: 3.516, pick_suitedNeighbor: 2.443,
    pick_highCardPenalty: 3.984, pick_highCardBelow: 9.756, pick_threshold: 29.681, risk_sameRankAsPickup: 3.796,
    risk_adjacentToPickup: 22.325, risk_gap2Pickup: 12.986, risk_pickupRank: 7.348, risk_pickupSuit: 1.377,
    risk_rankDiscarded: 3.656, risk_highCard: 2.198, disc_keepDrawn: 3.23, disc_highDiscarded: 4.459,
    disc_nearMeldKeep: 1.911
});

// ---------------------------------------------------------------------------------------------
// Master's neural network (Stage 2 neuroevolution, retrained for the v2.7 scoring on the weights above,
// generation 410): a small network that corrects Master's discard and draw judgement. The complete new
// Master (these weights + this network) beat the previous complete Master by +1.29 coins per deal
// (95% range 0.81 to 1.76) on 15,900 unseen duplicate deals at a 3-player table.
// With all parameters 0 it plays exactly like the weights-only Master.
// The training kit (training/neuro) imports this same code, so training and the game never differ.
// ---------------------------------------------------------------------------------------------
export const N_IN = 18;      // discard-network inputs
export const N_HID = 6;      // hidden neurons (tanh)
export const N_DRAW = 7;     // draw-correction inputs (linear)
// Parameter layout: [W1 (N_IN*N_HID) | b1 (N_HID) | w2 (N_HID) | b2 (1) | wd (N_DRAW)]
export const N_PARAMS = N_IN * N_HID + N_HID + N_HID + 1 + N_DRAW;

const view = (player, weights, extra = {}) => ({ hasSeenJoker: player.hasSeenJoker, aiWeights: weights, ...extra });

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
    // weights: the hand-tuned weights the network corrects (default: the shipped Master weights)
    constructor(params, weights = MASTER_AI_WEIGHTS) { this.p = params; this.w = weights; }

    decideDraw(game, player, top) {
        const hand = [...player.hand, ...player.melds.flat()];
        const v = view(player, this.w, { hand, melds: [] });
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
        return base + 10 * drawNet(this.p, x) >= this.w.pick_threshold ? 'discard' : 'stock';
    }

    chooseDiscard(game, player, cards, drawnCard, source) {
        const me = game.players.indexOf(player);
        const pool = game._aiDiscardPool(cards, player);
        const v = view(player, this.w);
        const { next, nextLog, maxPickups } = opponentSignals(game, me);
        const phase = Math.min(1, game.discard_history.length / 60);
        const stock = game.stock_pile.length / 120;
        const players = (game.players.length - 2) / 2;
        const jokers = cards.filter(c => game.isJoker(c, player)).length / 2;
        let hidCover = 0;
        if (game.settings.hiddenJoker && !player.hasSeenJoker && (this.w.disc_hidCover || this.w.disc_hidCoverPure)) {
            const pureNow = player.canRevealJoker || game.hasPureSequenceAvailable({ hand: cards, melds: [], hasSeenJoker: false });
            hidCover = (pureNow ? this.w.disc_hidCoverPure : this.w.disc_hidCover) || 0;
        }

        const options = [];
        for (const card of pool) {
            if (game.isJoker(card, player) && pool.length > 1) continue;
            if (source === 'discard' && card === drawnCard && pool.length > 1) continue;
            let score = game._discardScore(card, pool, v, drawnCard, next);
            if (hidCover) {
                // Joker not yet seen: any rank may turn out to be the joker. Throwing a card whose rank
                // we still hold keeps that chance; throwing the last card of a rank gives it up.
                const stillHeld = cards.some(c => c !== card && c.rank === card.rank);
                if (!stillHeld) score += hidCover;
            }
            options.push({ card, score });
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
export const MASTER_NEURAL_PARAMS = Object.freeze([
    0.216823, 0.733171, -0.231181, 0.249383, 0.279463, -0.777093, -0.066836, 0.038675, 0.332767, -0.031916,
    -0.190817, 0.669918, 0.510259, 0.043181, 0.069609, 0.135102, -0.024273, -0.130996, -0.162678, 0.913248,
    0.043308, -0.223567, 0.181263, -0.35927, -0.194905, -0.36546, 0.335679, -0.275336, 0.639553, 0.80714,
    -0.115361, 0.044525, -0.425032, -0.509679, -0.278013, -0.133942, -0.293698, 0.061116, -0.105305, 0.284598,
    0.144134, 0.260107, 0.144327, -0.128386, 0.695805, -0.351287, -0.135536, -0.022682, 0.383575, -0.191262,
    0.206467, 0.067351, 0.453112, 0.563793, -0.162852, -0.10078, 0.178759, 0.139714, -0.032392, -0.021836,
    -0.631949, 0.375928, -0.445956, 0.511675, -0.091868, -0.683838, 0.002206, 0.106402, -0.349956, 0.058734,
    -0.490458, 0.034639, 0.277365, -0.604985, 0.467014, 0.127959, 0.554061, 0.413637, -0.306945, -0.418024,
    0.425632, -0.396746, 0.548611, 0.014505, -0.346195, 0.243011, 0.482984, 0.411972, 0.339771, -0.767968,
    -0.306296, 1.056019, -0.142201, 0.095636, -0.208413, 0.175, 0.585994, -0.157787, 0.424566, -0.404647,
    0.121276, -0.107714, -0.025449, 0.526748, 0.319313, 0.289767, -0.230968, -0.355307, 0.186993, -0.018111,
    -0.133581, 0.410259, 0.127583, -0.193953, 0.148139, -0.549293, 0.115126, -0.145589, 0.068047, 0.453799,
    0.304369, -0.190842, 0.307269, -0.024754, -0.305706, -0.204368, -0.498653, -0.079776
]);
const MASTER_NEURAL_POLICY = new NeuroPolicy(MASTER_NEURAL_PARAMS);

export class RummyGameLogic {
    constructor(playerNames, gameSettings) {
        this.settings = gameSettings;
        this.players = playerNames.map((name, i) => new Player(name, i > 0));
        this.scores = new Array(this.players.length).fill(0);
        this.currentRound = 1;
        this.deck = new Deck(3);
        this.stock_pile = []; this.discard_pile = []; this.wild_joker = null;
        this.current_player_index = 0;
        this.turn_state = 'DRAW';
        this.message = { text: '' };
        this.rankMap = new Map(['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].map((r, i) => [r, i]));
        this.discard_history = [];
        this.pickup_log = {};
        this.setup_round();
    }
    
// rummy-logic.js - PART 2 of 7

    setup_round() {
        this.deck = new Deck(3);
        this.players.forEach((p, i) => {
            p.resetForNewRound();
            if (!this.settings.hiddenJoker) p.hasSeenJoker = true;
            this.pickup_log[i] = [];
        });
        this.discard_history = [];
        // Pick the wild joker; printed jokers turned up on the way go back into the deck.
        const skippedJokers = [];
        do {
            this.wild_joker = this.deck.deal();
            if (this.wild_joker && this.wild_joker.rank === 'JOKER') skippedJokers.push(this.wild_joker);
        } while (this.wild_joker && this.wild_joker.rank === 'JOKER');
        if (skippedJokers.length) {
            this.deck.cards.push(...skippedJokers);
            this.deck.shuffle();
        }
        this.stock_pile = this.deck.cards;
        if (this.stock_pile.length > 0) {
            this.discard_pile = [this.stock_pile.pop()];
            this.discard_history.push(this.discard_pile[0]);
        } else {
            this.discard_pile = [];
        }
        this.turn_state = 'SETUP';
        // Rotate the first player each round (round 1 -> You, round 2 -> Computer 1, ...)
        this.current_player_index = (this.currentRound - 1) % this.players.length;
        this.penaltyPlayerIndex = null;
        this.lastRoundResult = null;
    }

    // --- STOCK / DISCARD ACCESS (single source of truth for drawing) ---
    // When the stock runs out, every discard except the top card is reshuffled into a new stock.
    replenishStockIfNeeded() {
        if (this.stock_pile.length > 0 || this.discard_pile.length <= 1) return false;
        const top = this.discard_pile.pop();
        const recycled = this.discard_pile.splice(0, this.discard_pile.length);
        this.discard_pile.push(top);
        // stock_pile and deck.cards are the same array, so mutate in place
        this.stock_pile.push(...recycled);
        this.deck.shuffle();
        return true;
    }

    takeFromStock() {
        this.replenishStockIfNeeded();
        return this.deck.deal();
    }

    takeFromDiscard() {
        const card = this.discard_pile.pop() || null;
        if (card) {
            if (!this.pickup_log[this.current_player_index]) this.pickup_log[this.current_player_index] = [];
            this.pickup_log[this.current_player_index].push(card);
        }
        return card;
    }

    // --- REFACTORED HELPER FUNCTIONS (They now accept a player object directly) ---
    isJoker(card, player) {
        if (!card || !player) return false;
        return card.rank === 'JOKER' || (player.hasSeenJoker && this.wild_joker && card.rank === this.wild_joker.rank);
    }

   isPureSequence(meld, player) {
        // A pure sequence must first be a valid run
        if (!this._validateRun(meld, player)) {
            return false;
        }

        // If any printed joker is present it can never be pure
        if (meld.some(card => card.rank === 'JOKER')) {
            return false;
        }

        // When the player hasn't seen the joker yet (or when a falsy value is
        // passed instead of a player object) jokers are not considered, so the
        // above checks are sufficient.
        if (!player || !player.hasSeenJoker || !this.wild_joker) {
            return true;
        }

        // At this point the player knows the wild joker. If the sequence
        // contains any card of the wild joker's rank, it might still be a pure
        // run if that card is used naturally (e.g., 4♦ 5♦ 6♦ when 5s are wild).
        if (meld.some(card => card.rank === this.wild_joker.rank)) {
            const tempPlayer = new Player('temp', true);
            tempPlayer.hasSeenJoker = false; // Treat wild jokers as normal
            return this._validateRun(meld, tempPlayer);
        }

        // No jokers of any kind are present
        return true;
    }

    _validateRun(cards, player) {
        if (cards.length < 3) return false;
        
        // --- THIS IS THE FIX ---
        // First, check for a Golden Rummy (e.g., 9♣ 9♣ 9♣)
        const firstCard = cards[0];
        if (cards.every(card => card.rank === firstCard.rank && card.suit === firstCard.suit)) {
            return true;
        }
        // --- END OF FIX ---

        const jokers = cards.filter(c => this.isJoker(c, player));
        const nonJokers = cards.filter(c => !this.isJoker(c, player));
        if (nonJokers.length === 0) return true;
        
        const nonJokerRanks = nonJokers.map(c => c.rank);
        if (new Set(nonJokerRanks).size !== nonJokerRanks.length) return false;
        
        const suit = nonJokers[0].suit;
        if (nonJokers.some(c => c.suit !== suit)) return false;
        
        const sortedNonJokers = [...nonJokers].sort((a, b) => this.rankMap.get(a.rank) - this.rankMap.get(b.rank));
        const gaps1 = this._calculateGaps(sortedNonJokers, this.rankMap);
        if (gaps1 <= jokers.length) return true;

        if (sortedNonJokers.some(c => c.rank === 'A')) {
            const akqRankMap = new Map(this.rankMap);
            akqRankMap.set('A', 13);
            const akqSorted = [...nonJokers].sort((a, b) => (akqRankMap.get(a.rank) ?? -1) - (akqRankMap.get(b.rank) ?? -1));
            const gaps2 = this._calculateGaps(akqSorted, akqRankMap);
            if (gaps2 <= jokers.length) return true;
        }
        return false;
    }

// rummy-logic.js - PART 3 of 7

    _validateSet(cards, player) {
        if (cards.length < 3) return false;
        const nonJokers = cards.filter(c => !this.isJoker(c, player));
        if (nonJokers.length === 0) return true;
        if (cards.length > 4) return false;
        const rank = nonJokers[0].rank;
        if (nonJokers.some(c => c.rank !== rank)) return false;
        const suits = nonJokers.map(c => c.suit);
        return new Set(suits).size === suits.length;
    }

    // Index combinations of `pool` (sorted ascending), size k, in lexicographic order.
    _indexCombos(pool, k, out) {
        const n = pool.length;
        if (k > n || k <= 0) return;
        const idx = [];
        const rec = (start) => {
            if (idx.length === k) { out.push(idx.map(i => pool[i])); return; }
            for (let i = start; i <= n - (k - idx.length); i++) { idx.push(i); rec(i + 1); idx.pop(); }
        };
        rec(0);
    }

    // Groups card positions so that any valid meld lies inside one group:
    // a run's non-joker cards share a suit, a set's share a rank, and all-joker melds use jokers only.
    _meldPools(cards, player) {
        const jokers = [];
        const bySuit = new Map();
        const byRank = new Map();
        cards.forEach((c, i) => {
            if (this.isJoker(c, player)) { jokers.push(i); return; }
            if (!bySuit.has(c.suit)) bySuit.set(c.suit, []);
            bySuit.get(c.suit).push(i);
            if (!byRank.has(c.rank)) byRank.set(c.rank, []);
            byRank.get(c.rank).push(i);
        });
        const merge = (a) => [...a, ...jokers].sort((x, y) => x - y);
        return {
            jokers,
            runPools: [...bySuit.values()].map(merge),
            setPools: [...byRank.values()].map(merge)
        };
    }

    // Same result (same melds, same order) as testing every 3-6 card combination of the hand,
    // but only combinations that could possibly be valid are generated.
    _getAllPossibleMelds(hand, player) {
        const runs = [];
        const sets = [];
        const { jokers, runPools, setPools } = this._meldPools(hand, player);
        const seen = new Set();
        const candidates = [];
        const add = (pools, maxK) => {
            for (const pool of pools) {
                for (let k = 3; k <= Math.min(6, maxK); k++) {
                    const combos = [];
                    this._indexCombos(pool, k, combos);
                    for (const combo of combos) {
                        const key = combo.join(',');
                        if (seen.has(key)) continue;
                        seen.add(key);
                        candidates.push(combo);
                    }
                }
            }
        };
        add([jokers], 6);
        add(runPools, 6);
        add(setPools, 6);
        // Original order: by size, then lexicographic by position in the hand.
        candidates.sort((a, b) => {
            if (a.length !== b.length) return a.length - b.length;
            for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
            return 0;
        });
        for (const combo of candidates) {
            const meld = combo.map(i => hand[i]);
            if (this._validateRun(meld, player)) runs.push(meld);
            else if (this._validateSet(meld, player)) sets.push(meld);
        }
        return { runs, sets };
    }

    _calculateGaps(nonJokers, rankMap) {
        let gaps = 0;
        for (let i = 0; i < nonJokers.length - 1; i++) {
            const v1 = rankMap.get(nonJokers[i].rank);
            const v2 = rankMap.get(nonJokers[i + 1].rank);
            if (v1 === undefined || v2 === undefined) return Infinity;
            gaps += (v2 - v1) - 1;
        }
        return gaps;
    }
    // --- END OF HELPER REFACTOR ---


    // --- AI STRATEGY FUNCTIONS ---
    // The new autoMeld function, as designed by you.
    // autoMeld is a pure function of (card ranks/suits in order, joker visibility, wild rank),
    // so its result is cached by that key and replayed onto the actual card objects.
    // Which arranger groups a hand: 'best' (exact search for the fewest points) or 'greedy' (the original one).
    // The player's own choice wins, then the choice of the AI whose turn is being played, then 'best'.
    _arrangerFor(player) {
        return (player && player.arranger) || this._turnArranger || 'best';
    }

    autoMeld(player) {
        const hand = [...player.hand, ...player.melds.flat()];
        const arranger = this._arrangerFor(player);
        const key = `${arranger[0]}${player.hasSeenJoker ? 1 : 0}${this.wild_joker ? this.wild_joker.rank : '-'}|` + hand.map(c => c.rank + c.suit[0]).join(',');
        const cache = RummyGameLogic._autoMeldCache;
        const hit = cache.get(key);
        if (hit) {
            player.melds = hit.melds.map(m => m.map(i => hand[i]));
            player.hand = hit.rest.map(i => hand[i]);
            return;
        }
        if (arranger === 'greedy') this._autoMeldUncached(player);
        else this._autoMeldBest(player);
        const pos = new Map(hand.map((c, i) => [c, i]));
        if (cache.size >= RummyGameLogic.AUTOMELD_CACHE_LIMIT) cache.clear();
        cache.set(key, { melds: player.melds.map(m => m.map(c => pos.get(c))), rest: player.hand.map(c => pos.get(c)) });
    }

    // Exact arrangement: of all ways to group the cards into valid melds, keep the one that leaves the
    // fewest points (as computeHandPoints counts them). Ties go to the hand closest to a declaration:
    // a pure sequence, then a second sequence, then more cards grouped, then more pure sequences.
    // Each card is either left loose or put in one meld whose lowest card it is, so every grouping is
    // visited exactly once.
    _autoMeldBest(player) {
        const cards = [...player.hand, ...player.melds.flat()];
        const n = cards.length;
        const pos = new Map(cards.map((c, i) => [c, i]));
        const value = cards.map(c => (this.isJoker(c, player) ? 0 : c.getPoints()));
        const { runs, sets } = this._getAllPossibleMelds(cards, player);
        const byLow = Array.from({ length: n }, () => []);
        const addMeld = (meld, isRun) => {
            let mask = 0, low = n, pts = 0;
            for (const c of meld) { const i = pos.get(c); mask |= 1 << i; if (i < low) low = i; pts += value[i]; }
            byLow[low].push({ meld, mask, pts, size: meld.length, isRun, isPure: isRun && this.isPureSequence(meld, player) });
        };
        runs.forEach(m => addMeld(m, true));
        sets.forEach(m => addMeld(m, false));

        let best = null, bestKey = null;
        const chosen = [];
        const better = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
        const leaf = (loosePts) => {
            let pure = 0, runCount = 0, grouped = 0, setPts = 0, meldPts = 0;
            for (const m of chosen) {
                grouped += m.size; meldPts += m.pts;
                if (m.isRun) { runCount++; if (m.isPure) pure++; } else setPts += m.pts;
            }
            let points = loosePts;
            if (pure < 1) points += meldPts;
            else if (runCount < 2) points += setPts;
            const key = [points, -Math.min(pure, 1), -Math.min(runCount, 2), -grouped, -pure];
            if (!bestKey || better(key, bestKey)) { bestKey = key; best = [...chosen]; }
        };
        const walk = (i, used, loosePts) => {
            while (i < n && (used >> i) & 1) i++;
            if (i >= n) { leaf(loosePts); return; }
            const bit = 1 << i;
            for (const m of byLow[i]) {
                if (m.mask & used) continue;
                chosen.push(m); walk(i + 1, used | m.mask, loosePts); chosen.pop();
            }
            walk(i + 1, used | bit, loosePts + value[i]);
        };
        walk(0, 0, 0);

        const order = m => (m.isPure ? 0 : m.isRun ? 1 : 2);
        best.sort((a, b) => order(a) - order(b));
        const usedMask = best.reduce((acc, m) => acc | m.mask, 0);
        player.melds = best.map(m => m.meld);
        player.hand = cards.filter((c, i) => !((usedMask >> i) & 1));
    }

   _autoMeldUncached(player) {
        const hand = [...player.hand, ...player.melds.flat()];
        player.melds = []; // Start fresh
        let remainingCards = [...hand];
        let finalMelds = [];

        const without = (source, items) => {
            const remaining = [...source];
            for (const item of items) {
                const idx = remaining.findIndex(c => c.rank === item.rank && c.suit === item.suit);
                if (idx > -1) remaining.splice(idx, 1);
            }
            return remaining;
        };
        const meldPoints = (meld) => meld.reduce((s, c) => s + c.getPoints(), 0);

        // --- A simpler, more robust greedy algorithm ---

        // Phase 1: Greedily find all possible PURE sequences.
        let changed = true;
        while(changed) {
            changed = false;
            const pureRuns = this._getAllPossibleMelds(remainingCards, player).runs.filter(r => this.isPureSequence(r, player));
            if (pureRuns.length > 0) {
                // Prioritize the pure run that saves the most points
                pureRuns.sort((a,b) => meldPoints(b) - meldPoints(a)); 
                const bestPureRun = pureRuns[0];
                finalMelds.push(bestPureRun);
                remainingCards = without(remainingCards, bestPureRun);
                changed = true;
            }
        }
        
        // Phase 2: Greedily find all possible IMPURE sequences.
        changed = true;
        while(changed) {
            changed = false;
            const impureRuns = this._getAllPossibleMelds(remainingCards, player).runs;
            if(impureRuns.length > 0) {
                impureRuns.sort((a,b) => meldPoints(b) - meldPoints(a));
                const bestImpureRun = impureRuns[0];
                finalMelds.push(bestImpureRun);
                remainingCards = without(remainingCards, bestImpureRun);
                changed = true;
            }
        }

        // Phase 3: Check if rules are met. If so, form all possible sets.
        const runCount = finalMelds.filter(m => this._validateRun(m, player)).length;
        const pureRunCount = finalMelds.filter(m => this.isPureSequence(m, player)).length;

        if (runCount >= 2 && pureRunCount >= 1) {
            changed = true;
            while(changed) {
                changed = false;
                const sets = this._getAllPossibleMelds(remainingCards, player).sets;
                if(sets.length > 0) {
                    sets.sort((a,b) => meldPoints(b) - meldPoints(a));
                    const bestSet = sets[0];
                    finalMelds.push(bestSet);
                    remainingCards = without(remainingCards, bestSet);
                    changed = true;
                }
            }
        }
        
        player.melds = finalMelds;
        player.hand = remainingCards; // The remaining cards are the deadwood
    }

// rummy-logic.js - PART 4 of 7

    _aiDifficulty() {
        return this.settings.aiDifficulty || 'hard';
    }

    // Weights for an AI player: its own set (used in training), else the game's setting, else the defaults.
    _weights(player) {
        if (player && player.aiWeights) return player.aiWeights;
        if (this.settings.aiWeights) return this.settings.aiWeights;
        return this.settings.aiDifficulty === 'master' ? MASTER_AI_WEIGHTS : DEFAULT_AI_WEIGHTS;
    }

    // Master plays every rule of Hard, only with tuned weights.
    _isHardLike() {
        const d = this._aiDifficulty();
        return d === 'hard' || d === 'master';
    }

    _rankIndex(rank) {
        if (rank === 'A') return 1;
        if (rank === 'J') return 11;
        if (rank === 'Q') return 12;
        if (rank === 'K') return 13;
        return parseInt(rank, 10);
    }

    _rankDistance(rankA, rankB) {
        const a = this._rankIndex(rankA);
        const b = this._rankIndex(rankB);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
        const lowDistance = Math.abs(a - b);
        const highA = rankA === 'A' ? 14 : a;
        const highB = rankB === 'A' ? 14 : b;
        return Math.min(lowDistance, Math.abs(highA - highB));
    }

    _countDiscardedRank(rank) {
        return this.discard_history.filter(card => card.rank === rank).length;
    }

    _getPotentialDetails(hand, player) {
        const tempPlayer = new Player('dummy', true);
        tempPlayer.hand = [...hand];
        tempPlayer.hasSeenJoker = player.hasSeenJoker;
        this.autoMeld(tempPlayer);

        const runCount = tempPlayer.melds.filter(meld => this._validateRun(meld, tempPlayer)).length;
        const pureRunCount = tempPlayer.melds.filter(meld => this.isPureSequence(meld, tempPlayer)).length;
        const deadwoodPoints = tempPlayer.hand.reduce((sum, card) => {
            return sum + (this.isJoker(card, tempPlayer) ? 0 : card.getPoints());
        }, 0);
        const validation = this.validateDeclaration(tempPlayer);

        return {
            deadwood: tempPlayer.hand,
            melds: tempPlayer.melds,
            runCount,
            pureRunCount,
            deadwoodPoints,
            isValidDeclaration: validation.isValid
        };
    }

    _scoreNearMeldCards(deadwood, allCards, player) {
        const W = this._weights(player);
        let bonus = 0;
        const nonJokers = allCards.filter(card => !this.isJoker(card, player) && card.rank !== 'JOKER');

        for (const card of deadwood) {
            if (this.isJoker(card, player)) {
                bonus += W.near_joker;
                continue;
            }

            const sameRank = nonJokers.filter(other => other !== card && other.rank === card.rank && other.suit !== card.suit).length;
            if (sameRank >= 2) bonus += W.near_sameRank2;
            else if (sameRank === 1) bonus += W.near_sameRank1;

            const suitedCards = nonJokers.filter(other => other !== card && other.suit === card.suit);
            if (suitedCards.some(other => this._rankDistance(other.rank, card.rank) === 1)) bonus += W.near_suited1;
            if (suitedCards.some(other => this._rankDistance(other.rank, card.rank) === 2)) bonus += W.near_suited2;

            const discardedRankCount = this._countDiscardedRank(card.rank);
            if (discardedRankCount >= 2) bonus -= W.near_rankDiscarded;
        }

        return bonus;
    }

    _evaluateHandPotential(hand, player) {
        const W = this._weights(player);
        const details = this._getPotentialDetails(hand, player);
        let score = details.deadwoodPoints;

        for (const c of details.deadwood) {
            if (c.getPoints() >= 10 && this.discard_history.some(d => d.rank === c.rank)) {
                score += W.pot_highDeadwoodSeen;
            }
        }

        if (details.isValidDeclaration) {
            score -= W.pot_valid;
        } else {
            score -= details.melds.length * W.pot_perMeld;
            score -= details.pureRunCount * W.pot_perPure;
            if (details.runCount >= 2) score -= W.pot_twoRuns;
        }

        score -= this._scoreNearMeldCards(details.deadwood, hand, player);
        return score;
    }

    _canCardCompleteMeld(card, hand, player, pureOnly = false) {
        const others = hand.filter(c => c !== card);
        const { jokers, runPools, setPools } = this._meldPools(others, player);
        let pools;
        if (this.isJoker(card, player)) {
            pools = [jokers, ...runPools, ...(pureOnly ? [] : setPools)];
        } else {
            const sameSuit = others.map((c, i) => i).filter(i => !this.isJoker(others[i], player) && others[i].suit === card.suit);
            const sameRank = others.map((c, i) => i).filter(i => !this.isJoker(others[i], player) && others[i].rank === card.rank);
            pools = [[...sameSuit, ...jokers].sort((x, y) => x - y)];
            if (!pureOnly) pools.push([...sameRank, ...jokers].sort((x, y) => x - y));
        }
        for (const pool of pools) {
            for (let size = 2; size <= 5; size++) {
                const combos = [];
                this._indexCombos(pool, size, combos);
                for (const combo of combos) {
                    const meld = [card, ...combo.map(i => others[i])];
                    if (pureOnly && this.isPureSequence(meld, player)) return true;
                    if (!pureOnly && (this._validateRun(meld, player) || this._validateSet(meld, player))) return true;
                }
            }
        }
        return false;
    }

    _scoreDiscardPickup(card, player) {
        if (!card) return -Infinity;
        if (this.isJoker(card, player)) return 100;
        const W = this._weights(player);

        const hand = [...player.hand, ...player.melds.flat()];
        const currentScore = this._evaluateHandPotential(hand, player);
        const scoreWithCard = this._evaluateHandPotential([...hand, card], player);
        let pickupScore = currentScore - scoreWithCard;

        if (this._canCardCompleteMeld(card, [...hand, card], player, true)) pickupScore += W.pick_completesPure;
        else if (this._canCardCompleteMeld(card, [...hand, card], player, false)) pickupScore += W.pick_completesAny;

        const sameRankCount = hand.filter(c => c.rank === card.rank && c.suit !== card.suit).length;
        if (sameRankCount >= 2) pickupScore += W.pick_sameRank2;
        else if (sameRankCount === 1) pickupScore += W.pick_sameRank1;

        const suitedNeighbors = hand.filter(c => c.suit === card.suit && this._rankDistance(c.rank, card.rank) <= 2);
        pickupScore += suitedNeighbors.length * W.pick_suitedNeighbor;

        if (card.getPoints() >= 10 && pickupScore < W.pick_highCardBelow) pickupScore -= W.pick_highCardPenalty;
        return pickupScore;
    }

    _scoreDiscardRisk(card, nextPlayerIndex, player = null) {
        if (!card) return 0;
        const W = this._weights(player);
        let risk = 0;
        const nextLog = this.pickup_log[nextPlayerIndex] || [];
        const lastPickup = nextLog[nextLog.length - 1];

        if (lastPickup) {
            if (card.rank === lastPickup.rank) risk += W.risk_sameRankAsPickup;
            if (card.suit === lastPickup.suit && this._rankDistance(card.rank, lastPickup.rank) <= 1) risk += W.risk_adjacentToPickup;
            else if (card.suit === lastPickup.suit && this._rankDistance(card.rank, lastPickup.rank) === 2) risk += W.risk_gap2Pickup;
        }

        // Only what everyone at the table can see: the cards the next player picked up from the
        // discard pile earlier in this deal (never their actual hand).
        const earlierPickups = nextLog.slice(0, -1);
        if (earlierPickups.some(c => c.rank === card.rank && c.suit !== card.suit)) risk += W.risk_pickupRank;
        if (earlierPickups.some(c => c.suit === card.suit && this._rankDistance(c.rank, card.rank) <= 1)) risk += W.risk_pickupSuit;

        if (this._countDiscardedRank(card.rank) >= 2) risk -= W.risk_rankDiscarded;
        if (card.getPoints() >= 10) risk -= W.risk_highCard;
        return risk;
    }

    // Master/Hard score for throwing `potentialDiscard` from `discardPool` (lower = better).
    _discardScore(potentialDiscard, discardPool, player, drawnCard, nextIndex) {
        const difficulty = this._aiDifficulty();
        const W = this._weights(player);
        const tempHand = discardPool.filter(c => c !== potentialDiscard);
        let score = this._evaluateHandPotential(tempHand, player);

        if (difficulty !== 'easy') {
            score += this._scoreDiscardRisk(potentialDiscard, nextIndex, player);
            if (potentialDiscard === drawnCard) score += W.disc_keepDrawn;
            if (potentialDiscard.getPoints() >= 10 && this._countDiscardedRank(potentialDiscard.rank) > 0) score -= W.disc_highDiscarded;
        }

        if (this._isHardLike()) {
            const keptNearMeldBonus = this._scoreNearMeldCards([potentialDiscard], discardPool, player);
            score += W.disc_nearMeldKeep * Math.max(0, keptNearMeldBonus);
        }
        return score;
    }

    // The cards an AI considers throwing: its deadwood after arranging the 14 cards
    // (or every card if all 14 are in melds without a valid declaration).
    _aiDiscardPool(cards, player) {
        const temp = new Player('dummy', true);
        temp.hasSeenJoker = player.hasSeenJoker;
        temp.hand = [...cards];
        this.autoMeld(temp);
        return temp.hand.length ? temp.hand : [...cards];
    }

    _chooseAiDiscard(discardPool, player, drawnCard, drawnFromDiscard = false) {
        if (discardPool.length === 0) return null;

        const nextIndex = (this.current_player_index + 1) % this.players.length;
        let bestCard = null;
        let bestScore = Infinity;

        for (const potentialDiscard of discardPool) {
            if (this.isJoker(potentialDiscard, player) && discardPool.length > 1) continue;
            // Same rule as for the human: a card just picked from the discard pile cannot be thrown back.
            if (drawnFromDiscard && potentialDiscard === drawnCard && discardPool.length > 1) continue;

            const score = this._discardScore(potentialDiscard, discardPool, player, drawnCard, nextIndex);

            if (score < bestScore || (score === bestScore && potentialDiscard.getPoints() > (bestCard?.getPoints() || -1))) {
                bestScore = score;
                bestCard = potentialDiscard;
            }
        }

        return bestCard || discardPool.sort((a,b) => b.getPoints() - a.getPoints())[0];
    }

    // Weights or a policy may name the arranger the AI groups its cards with; otherwise AI_ARRANGER decides.
    executeAiTurn() {
        const player = this.players[this.current_player_index];
        const policy = player.aiPolicy || (!player.aiWeights && !this.settings.aiWeights && this._aiDifficulty() === 'master' ? MASTER_NEURAL_POLICY : null);
        this._turnArranger = (policy ? policy.arranger : this._weights(player).arranger) || RummyGameLogic.AI_ARRANGER || (this._isHardLike() ? 'best' : 'greedy');
        try {
            return this._executeAiTurnInner(player);
        } finally {
            this._turnArranger = null;
        }
    }

    _executeAiTurnInner(player) {

        if (this.settings.hiddenJoker && player.canRevealJoker && !player.hasSeenJoker) {
            player.hasSeenJoker = true;
        }

        // A learned policy makes the draw and discard choices; everything else is shared.
        if (player.aiPolicy) return this._executePolicyTurn(player, player.aiPolicy);
        // In the game, Master opponents play with Master's neural network.
        if (!player.aiWeights && !this.settings.aiWeights && this._aiDifficulty() === 'master') {
            return this._executePolicyTurn(player, MASTER_NEURAL_POLICY);
        }

        const discardTop = this.discard_pile[this.discard_pile.length - 1];
        let pickFromDiscard = false;
        if (discardTop) {
            if (this.isJoker(discardTop, player)) {
                pickFromDiscard = true;
            } else if (this._aiDifficulty() !== 'easy' && this._openCardWin(player, discardTop)) {
                pickFromDiscard = true;
            } else {
                const pickupScore = this._scoreDiscardPickup(discardTop, player);
                const threshold = this._aiDifficulty() === 'easy' ? 1 : this._aiDifficulty() === 'medium' ? 4 : this._weights(player).pick_threshold;
                if (pickupScore >= threshold) {
                    pickFromDiscard = true;
                }
            }
        }
        let drawnCard = null;
        let source = 'stock';
        if (pickFromDiscard) {
            drawnCard = this.takeFromDiscard();
            source = 'discard';
        } else {
            drawnCard = this.takeFromStock();
            if (!drawnCard) return { drawn: null, discarded: null, declared: false, source: null };
        }
        player.lastDrawnCard = drawnCard;

        const entireHand = [...player.hand, ...player.melds.flat()];
        if(drawnCard) entireHand.push(drawnCard);

        player.hand = entireHand;
        player.melds = [];

        // Try every possible final discard: if the remaining 13 cards form a valid
        // declaration, declare. This also catches hands where all 14 cards meld
        // (e.g. a 4-card run whose end card can be thrown).
        // Cheap pre-check first: only search when the greedy arrangement is close to complete.
        const quick = new Player('dummy', true);
        quick.hasSeenJoker = player.hasSeenJoker;
        quick.hand = [...entireHand];
        this.autoMeld(quick);
        const declaration = quick.hand.length <= 3
            ? this._findWinningDiscard(entireHand, player, source === 'discard' ? drawnCard : null)
            : null;
        if (declaration) {
            player.melds = declaration.melds;
            player.hand = [];
            player.lastDiscardedCard = declaration.discard;
            return { drawn: drawnCard, discarded: declaration.discard, declared: true, source };
        }

        this.autoMeld(player);

        let bestCardToDiscard = null;
        let discardPool = player.hand;
        if (discardPool.length === 0) {
            if (player.melds.length > 0) {
                player.melds.sort((a,b) => a.reduce((s,c)=>s+c.getPoints(),0) - b.reduce((s,c)=>s+c.getPoints(),0));
                const meldToBreak = player.melds.shift();
                discardPool = meldToBreak;
            } else {
                player.lastDiscardedCard = drawnCard;
                return { drawn: drawnCard, discarded: drawnCard, declared: false, source };
            }
        }

        bestCardToDiscard = this._chooseAiDiscard(discardPool, player, drawnCard, source === 'discard');

        if (!bestCardToDiscard) {
             bestCardToDiscard = discardPool.sort((a,b)=>b.getPoints()-a.getPoints())[0];
        }
        
        const finalDiscardPool = player.hand.length > 0 ? player.hand : discardPool;
        const discardIndex = finalDiscardPool.indexOf(bestCardToDiscard);
        if (discardIndex > -1) {
            finalDiscardPool.splice(discardIndex, 1);
        }
        if (player.hand.length === 0 && finalDiscardPool !== player.hand) {
            // We broke a meld to discard, so the remaining cards become the new hand
            player.hand = finalDiscardPool;
        }
        
        player.lastDiscardedCard = bestCardToDiscard;
        return { drawn: drawnCard, discarded: bestCardToDiscard, declared: false, source };
    }

    // Turn for an AI driven by player.aiPolicy = { decideDraw(game, player, top) -> 'discard'|'stock',
    // chooseDiscard(game, player, cards14, drawnCard, source) -> card }. Declares whenever it can.
    _executePolicyTurn(player, policy) {
        const top = this.discard_pile[this.discard_pile.length - 1];
        let source = 'stock';
        if (top && (this.isJoker(top, player) || this._openCardWin(player, top) || policy.decideDraw(this, player, top) === 'discard')) source = 'discard';
        const drawnCard = source === 'discard' ? this.takeFromDiscard() : this.takeFromStock();
        if (!drawnCard) return { drawn: null, discarded: null, declared: false, source: null };
        player.lastDrawnCard = drawnCard;
        const cards = [...player.hand, ...player.melds.flat(), drawnCard];
        player.melds = [];

        const declaration = this._findWinningDiscard(cards, player, source === 'discard' ? drawnCard : null);
        if (declaration) {
            player.melds = declaration.melds;
            player.hand = [];
            player.lastDiscardedCard = declaration.discard;
            return { drawn: drawnCard, discarded: declaration.discard, declared: true, source };
        }

        let discard = policy.chooseDiscard(this, player, cards, drawnCard, source);
        if (!cards.includes(discard) || (source === 'discard' && discard === drawnCard)) {
            discard = cards.find(c => c !== drawnCard && !this.isJoker(c, player)) || cards[0];
        }
        // Keep the hand arranged exactly as the rule-based AI would (melds of the 14 cards, minus the discard).
        const arranged = new Player('dummy', true);
        arranged.hasSeenJoker = player.hasSeenJoker;
        arranged.hand = [...cards];
        this.autoMeld(arranged);
        if (arranged.hand.includes(discard)) {
            player.melds = arranged.melds;
            player.hand = arranged.hand.filter(c => c !== discard);
        } else {
            player.hand = cards.filter(c => c !== discard);
            this.autoMeld(player);
        }
        player.lastDiscardedCard = discard;
        return { drawn: drawnCard, discarded: discard, declared: false, source };
    }

    // AI Assist: how the AI would arrange this player's cards, and (holding 14 cards) what it would throw.
    // Nothing is changed on the player. `forbiddenCard` is a card just taken from the discard pile.
    // withDraw: it is this player's turn to draw (13 cards), so also say whether Master would take the
    // open card, and if so what it would then throw (or that it could declare).
    // Returns { cards, mine: {melds, hand, points}, ai: {melds, hand, points}, discard, declare, after, draw }.
    adviseHand(player, forbiddenCard = null, withDraw = false) {
        const cards = [...player.melds.flat(), ...player.hand];
        const snapshot = (melds, hand) => {
            const t = new Player('assist', true);
            t.hasSeenJoker = player.hasSeenJoker;
            t.melds = melds; t.hand = hand;
            return { melds, hand, points: this.computeHandPoints(t) };
        };
        const mine = snapshot(player.melds.map(m => [...m]), [...player.hand]);
        const best = new Player('assist', true);
        best.hasSeenJoker = player.hasSeenJoker;
        best.arranger = 'best';
        best.hand = [...cards];
        this.autoMeld(best);
        let ai = snapshot(best.melds, best.hand);
        let discard = null, declare = false, after = null;
        if (cards.length === 14) {
            const win = this._findWinningDiscard(cards, player, forbiddenCard);
            if (win) {
                declare = true;
                discard = win.discard;
                ai = snapshot(win.melds, [win.discard]);
                after = 0;
            } else {
                const source = forbiddenCard ? 'discard' : 'stock';
                discard = MASTER_NEURAL_POLICY.chooseDiscard(this, player, cards, forbiddenCard || player.lastDrawnCard || null, source);
                if (!cards.includes(discard) || discard === forbiddenCard) discard = null;
                if (discard) {
                    const rest = new Player('assist', true);
                    rest.hasSeenJoker = player.hasSeenJoker;
                    rest.arranger = 'best';
                    rest.hand = cards.filter(c => c !== discard);
                    this.autoMeld(rest);
                    after = this.computeHandPoints(rest);
                    // Show the 13 kept cards arranged, with the card to throw at the end.
                    ai = snapshot(rest.melds, [...rest.hand, discard]);
                }
            }
        }
        let draw = null;
        if (withDraw && cards.length === 13 && this.discard_pile.length) {
            const top = this.discard_pile[this.discard_pile.length - 1];
            const openWin = this._openCardWin(player, top);
            const take = !!openWin || this.isJoker(top, player) || MASTER_NEURAL_POLICY.decideDraw(this, player, top) === 'discard';
            draw = { top, take, throwCard: null, declare: false, after: null };
            if (take) {
                const with14 = [...cards, top];
                const win = openWin || this._findWinningDiscard(with14, player, top);
                if (win) { draw.declare = true; draw.throwCard = win.discard; draw.after = 0; }
                else {
                    const t = MASTER_NEURAL_POLICY.chooseDiscard(this, player, with14, top, 'discard');
                    if (with14.includes(t) && t !== top) {
                        draw.throwCard = t;
                        const rest = new Player('assist', true);
                        rest.hasSeenJoker = player.hasSeenJoker;
                        rest.arranger = 'best';
                        rest.hand = with14.filter(c => c !== t);
                        this.autoMeld(rest);
                        draw.after = this.computeHandPoints(rest);
                    }
                }
            }
        }
        return { cards, mine, ai, discard, declare, after, draw };
    }

    // Would taking the open card let this player declare straight away? Checked before any
    // draw decision, so a winning open card is never left for the closed pile.
    // Returns the declaration ({ discard, melds }) or null.
    _openCardWin(player, top) {
        if (!top) return null;
        const with14 = [...player.hand, ...player.melds.flat(), top];
        return this._findWinningDiscard(with14, player, top);
    }

    // Returns { discard, melds } if throwing some card leaves a valid 13-card declaration.
    _findWinningDiscard(cards, player, forbiddenCard = null) {
        const tried = new Set();
        for (const candidate of cards) {
            if (candidate === forbiddenCard) continue;
            const key = `${candidate.rank}|${candidate.suit}`;
            if (tried.has(key)) continue; // identical cards from other decks give the same result
            tried.add(key);
            const temp = new Player('dummy', true);
            temp.hasSeenJoker = player.hasSeenJoker;
            temp.hand = cards.filter(c => c !== candidate);
            this.autoMeld(temp);
            if (temp.hand.length === 0 && this.validateDeclaration(temp).isValid) {
                return { discard: candidate, melds: temp.melds };
            }
        }
        return null;
    }

// rummy-logic.js - PART 5 of 7
    
    // --- CORE GAME AND SCORING FUNCTIONS ---
    // --- SCORING (gold coins: see calculateScores) ---
    // A wild-joker-rank card used in its natural place (e.g. 4♦ 5♦ 6♦ when 5s are wild)
    // does not count as joker usage for the joker-free double.
    static _autoMeldCache = new Map();
    static AUTOMELD_CACHE_LIMIT = 20000; // the training kit raises this
    // How computer players group their cards: null = by level (Hard and Master 'best', Easy and Medium 'greedy').
    // The exact arranger is worth about +15 coins a deal to Master (training/eval-arranger.mjs).
    static AI_ARRANGER = null;
    static WRONG_DECLARATION_PENALTY = 80; // points counted against a wrong declaration
    static DEAL_BASE_COINS = 80;           // a player with 0 points earns this; 80 points earns 0
    static WIN_BONUS_COINS = 20;           // the winner's extra on top of the base
    static MAX_POINTS_PER_LOSER = 80;

    // Coins for one deal (v2.7): every player earns from their OWN hand, so the coins measure how well each
    // one played, not how badly the others did. Winner: 80 + 20 bonus (doubled if joker-free). Everyone
    // else: 80 minus their card points (0 to 80). Wrong declaration: the declarer earns nothing and counts
    // 80 points; the others earn 80 minus their points (their hands arranged as well as possible).
    calculateScores(winnerIndex, penaltyPlayerIndex = null) {
        const n = this.players.length;
        const BASE = RummyGameLogic.DEAL_BASE_COINS;
        const result = {
            winnerIndex,
            penaltyPlayerIndex,
            points: new Array(n).fill(0),        // each player's card points this deal (lower is better)
            delta: new Array(n).fill(0),         // coins each player earns this deal
            basePoints: 0,                       // winner's coins before the joker-free doubling
            multiplier: 1,
            jokerFree: false,
            goldenRummy: false
        };

        if (penaltyPlayerIndex !== null) {
            this.players.forEach((player, index) => {
                if (index === penaltyPlayerIndex) { result.points[index] = BASE; return; }
                result.points[index] = this._bestHandPoints(player);
                result.delta[index] = BASE - result.points[index];
            });
        } else if (winnerIndex !== null) {
            this.players.forEach((player, index) => {
                if (index === winnerIndex) return;
                result.points[index] = this.computeHandPoints(player);
                result.delta[index] = BASE - result.points[index];
            });
            result.jokerFree = this.isJokerFreeDeclaration(this.players[winnerIndex]);
            result.goldenRummy = this.hasGoldenRummy(this.players[winnerIndex]);
            result.multiplier = result.jokerFree ? 2 : 1;
            result.basePoints = BASE + RummyGameLogic.WIN_BONUS_COINS;
            result.delta[winnerIndex] = result.basePoints * result.multiplier;
        }

        result.delta.forEach((d, i) => { this.scores[i] += d; });
        this.lastRoundResult = result;
        return result;
    }

    // Points of a hand arranged as well as possible, without touching the player's own grouping.
    _bestHandPoints(player) {
        const t = new Player('best', true);
        t.hasSeenJoker = player.hasSeenJoker;
        t.arranger = 'best';
        t.hand = [...player.hand, ...player.melds.flat()];
        this.autoMeld(t);
        return this.computeHandPoints(t);
    }

    // Golden Rummy ("Trial"): a meld of the exact same card from all three decks, e.g. 9♣ 9♣ 9♣.
    // Printed jokers don't count, even three of them.
    hasGoldenRummy(player) {
        if (!player) return false;
        return player.melds.some(m => m.length >= 3 && m[0].rank !== 'JOKER' &&
            m.every(c => c.rank === m[0].rank && c.suit === m[0].suit));
    }

    // True when every meld is valid with all wild-rank cards treated as ordinary cards
    // and no printed joker is used.
    isJokerFreeDeclaration(player) {
        if (!player || player.melds.length === 0) return false;
        const natural = new Player('natural', true);
        natural.hasSeenJoker = false; // wild-rank cards are only their face value
        return player.melds.every(meld =>
            meld.length > 0 &&
            !meld.some(c => c.rank === 'JOKER') &&
            (this._validateRun(meld, natural) || this._validateSet(meld, natural))
        );
    }

    // Deadwood value of a hand as currently arranged (hand cards + invalid melds), capped at 80.
    // Without a pure sequence every non-joker card counts.
    computeHandPoints(playerObj) {
        let totalPoints = 0;
        const cardValue = card => (this.isJoker(card, playerObj) ? 0 : card.getPoints());

        playerObj.hand.forEach(card => { totalPoints += cardValue(card); });

        let runCount = 0;
        let pureRunCount = 0;
        playerObj.melds.forEach(meld => {
            if (this._validateRun(meld, playerObj)) {
                runCount++;
                if (this.isPureSequence(meld, playerObj)) pureRunCount++;
            }
        });
        const canMeldSets = runCount >= 2 && pureRunCount >= 1;

        playerObj.melds.forEach(meld => {
            const isRun = this._validateRun(meld, playerObj);
            const isSet = this._validateSet(meld, playerObj);
            const counts = pureRunCount < 1 || (!isRun && !(isSet && canMeldSets));
            if (counts) meld.forEach(card => { totalPoints += cardValue(card); });
        });

        return Math.min(totalPoints, RummyGameLogic.MAX_POINTS_PER_LOSER);
    }

    // Score change for a player in the round just finished (used by the showdown screen).
    calculatePlayerPoints(player) {
        const index = typeof player === 'number' ? player : this.players.indexOf(player);
        if (this.lastRoundResult) return this.lastRoundResult.delta[index] || 0;
        const playerObj = this.players[index];
        return playerObj ? this.computeHandPoints(playerObj) : 0;
    }

// rummy-logic.js - PART 6 of 7

    getHandAnalysis(player) {
        const tempPlayer = new Player(player.name, player.isAi);
        tempPlayer.hand = [...player.hand];
        tempPlayer.melds = [...player.melds];
        tempPlayer.hasSeenJoker = player.hasSeenJoker;

        this.autoMeld(tempPlayer);
        
        const deadwood = tempPlayer.hand;
        const realPoints = deadwood.reduce((total, card) => total + (this.isJoker(card, tempPlayer) ? 0 : card.getPoints()), 0);

        return { 
            realPoints: realPoints,
            melds: tempPlayer.melds,
            deadwood: deadwood 
        };
    }

    validateDeclaration(player) {
        if (player.name !== 'dummy') {
            const playerIndex = this.players.indexOf(player);
             if (this.penaltyPlayerIndex === playerIndex) return { isValid: false, message: "Wrong Declaration"};
        }
       
        const allMeldedCards = player.melds.flat();
        if (allMeldedCards.length > 0 && allMeldedCards.length !== 13) {
             return { isValid: false, message: `Declaration must use 13 cards. You have ${allMeldedCards.length}.` };
        }
        let runCount = 0, pureRunCount = 0;
        for (const meld of player.melds) {
            if (meld.length === 0) continue; 
            const isRun = this._validateRun(meld, player);
            const isSet = this._validateSet(meld, player);
            if (!isRun && !isSet) return { isValid: false, message: `Invalid group: [${meld.map(c=>c.toString()).join(', ')}]`};
            if (isRun) {
                runCount++;
                if (this.isPureSequence(meld, player)) pureRunCount++;
            }
        }
        if (runCount < 2) return { isValid: false, message: "You need at least two runs." };
        if (pureRunCount < 1) return { isValid: false, message: "You need at least one pure sequence." };
        return { isValid: true, message: "Valid declaration!" };
    }
    
    endRound(winnerIndex, penaltyPlayerIndex = null) {
        this.turn_state = 'ROUND_OVER';
        if (winnerIndex !== null) this.current_player_index = winnerIndex;
        this.penaltyPlayerIndex = penaltyPlayerIndex;
        this.players.forEach((p, i) => {
            if (i !== winnerIndex && p.isAi) {
                this.autoMeld(p);
            }
        });
        this.calculateScores(winnerIndex, penaltyPlayerIndex);
    }

    startNextRound() { this.currentRound++; this.setup_round(); }

    playerDrawFromStock() {
        const player = this.players[this.current_player_index];
        const card = this.takeFromStock();
        if(card) player.addCards([card]);
        this.turn_state = 'ACTION';
        return card;
    }
    playerDrawFromDiscard() {
        const player = this.players[this.current_player_index];
        const card = this.takeFromDiscard();
        if(card) player.addCards([card]);
        this.turn_state = 'ACTION';
        return card;
    }

// rummy-logic.js - PART 7 of 7

    playerDiscardCard(card) { 
        if(card) { 
            this.discard_pile.push(card); 
            this.discard_history.push(card); 
        } 
    }
    groupSelectedCards() {
        const player = this.players[this.current_player_index];
        if(player.isAi || player.selectedIndices.length===0) return;
        const cardsToMeld = [];
        const newHand = player.hand.filter((card, index) => {
            if (player.selectedIndices.includes(index)) {
                cardsToMeld.push(card);
                return false;
            }
            return true;
        });
        if(cardsToMeld.length > 0) {
            player.hand = newHand;
            player.melds.push(cardsToMeld);
            player.selectedIndices = [];
        }
    }
    ungroupMeld(meldIndex) {
        const player = this.players[this.current_player_index];
        if(player.isAi || !player.melds[meldIndex]) return;
        player.hand.push(...player.melds.splice(meldIndex, 1)[0]);
        player.sortHand();
    }
    // Hidden-joker rule: a player may see the joker once their cards hold a pure sequence
    // (arranged or not). Once earned, the right is kept for the rest of the deal.
    hasPureSequenceAvailable(player) {
        const allCards = [...player.hand, ...player.melds.flat()];
        const { runs } = this._getAllPossibleMelds(allCards, player);
        return runs.some(run => this.isPureSequence(run, player));
    }
    updateJokerRevealRight(player) {
        if (this.settings.hiddenJoker && !player.canRevealJoker && this.hasPureSequenceAvailable(player)) {
            player.canRevealJoker = true;
        }
        return player.canRevealJoker;
    }
    // Called once the 13 cards are dealt: a pure sequence in the dealt hand counts straight away.
    grantInitialJokerReveal() {
        this.players.forEach(p => this.updateJokerRevealRight(p));
    }
    nextTurn() {
        if (this.turn_state === 'ROUND_OVER') return;
        const previousPlayer = this.players[this.current_player_index];
        this.updateJokerRevealRight(previousPlayer);
        previousPlayer.selectedIndices = [];
        this.current_player_index = (this.current_player_index + 1) % this.players.length;
        this.turn_state = 'DRAW';
    }
}

export { Card, Deck }; // for save-deal.js
