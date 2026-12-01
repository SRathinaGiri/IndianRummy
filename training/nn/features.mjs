import { MASTER_AI_WEIGHTS } from '../sim.mjs';

// features.mjs - turns a position into numbers for the network, using only what this player can see:
// its own cards, the wild joker (once seen), the discard pile, and what opponents picked up.
const SUITS = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUIT_I = Object.fromEntries(SUITS.map((s, i) => [s, i]));
const RANK_I = Object.fromEntries(RANKS.map((r, i) => [r, i]));
export const cardIndex = (c) => (c.rank === 'JOKER' ? 52 : RANK_I[c.rank] * 4 + SUIT_I[c.suit]);

// Layout of the input vector
const O_HAND = 0;          // 53: my 13 cards, count per card type /3 (index 52 = printed jokers)
const O_WILD = 53;         // 14: wild-joker rank one-hot (13) + "seen" flag
const O_SUM = 67;          // 8: hand structure from the game's own meld finder
const O_DISC = 75;         // 53: the card I am throwing (one-hot)
const O_HIST = 128;        // 53: all discarded cards so far, count /3
const O_NEXT = 181;        // 53: cards the next player picked up, count /3
const O_OPP = 234;         // 53: cards any opponent picked up, count /3
const O_MISC = 287;        // 6: stock size, game length, players 2/3/4, constant
const O_EXPERT = 293;      // 4: Master's own judgement (head start; the network learns where it is wrong)
export const N_FEATURES = 297;

/**
 * Features of the position after `player` keeps `hand13` and throws `discard`.
 * `details` = game._getPotentialDetails(hand13, player) (passed in so callers can reuse it).
 * `ctx` = { pool, drawnCard }: the cards Master would choose among and the card drawn this turn.
 */
export function encode(game, player, hand13, discard, details, ctx = {}) {
    const x = new Float32Array(N_FEATURES);
    for (const c of hand13) x[O_HAND + cardIndex(c)] += 1 / 3;
    if (player.hasSeenJoker && game.wild_joker) { x[O_WILD + RANK_I[game.wild_joker.rank]] = 1; x[O_WILD + 13] = 1; }

    x[O_SUM + 0] = details.deadwoodPoints / 80;
    x[O_SUM + 1] = details.deadwood.length / 13;
    x[O_SUM + 2] = details.melds.length / 4;
    x[O_SUM + 3] = details.pureRunCount / 2;
    x[O_SUM + 4] = details.runCount / 3;
    x[O_SUM + 5] = details.isValidDeclaration ? 1 : 0;
    x[O_SUM + 6] = Math.max(0, Math.min(1, game._scoreNearMeldCards(details.deadwood, hand13, player) / 80));
    x[O_SUM + 7] = hand13.filter(c => game.isJoker(c, player)).length / 3;

    if (discard) x[O_DISC + cardIndex(discard)] = 1;
    for (const c of game.discard_history) x[O_HIST + cardIndex(c)] += 1 / 3;

    const me = game.players.indexOf(player);
    const n = game.players.length;
    const next = (me + 1) % n;
    for (let i = 0; i < n; i++) {
        if (i === me) continue;
        for (const c of (game.pickup_log[i] || [])) {
            x[O_OPP + cardIndex(c)] += 1 / 3;
            if (i === next) x[O_NEXT + cardIndex(c)] += 1 / 3;
        }
    }
    x[O_MISC + 0] = game.stock_pile.length / 150;
    x[O_MISC + 1] = Math.min(1, game.discard_history.length / 90);
    x[O_MISC + 2] = n === 2 ? 1 : 0;
    x[O_MISC + 3] = n === 3 ? 1 : 0;
    x[O_MISC + 4] = n === 4 ? 1 : 0;
    x[O_MISC + 5] = 1; // bias-like constant

    // Master's own judgement (lower = better for Master): its full discard score, its view of the hand,
    // the risk of feeding the next player, and how useful the thrown card was to this hand.
    const masterView = { hasSeenJoker: player.hasSeenJoker, aiWeights: MASTER_AI_WEIGHTS };
    const pool = ctx.pool || [...hand13, discard];
    const clip = (v, a) => Math.max(-a, Math.min(a, v));
    x[O_EXPERT + 0] = discard ? clip(game._discardScore(discard, pool, masterView, ctx.drawnCard || null, next) / 100, 3) : 0;
    x[O_EXPERT + 1] = clip(game._evaluateHandPotential(hand13, masterView) / 100, 3);
    x[O_EXPERT + 2] = discard ? clip(game._scoreDiscardRisk(discard, next, masterView) / 40, 1) : 0;
    x[O_EXPERT + 3] = discard ? clip(game._scoreNearMeldCards([discard], [...hand13, discard], masterView) / 40, 1) : 0;
    return x;
}

// Cards this player has not seen anywhere (approximate stock contents), as a list of {rank, suit} templates.
export function unseenCards(game, player, myCards) {
    const counts = new Array(53).fill(0);
    for (let i = 0; i < 52; i++) counts[i] = 3;
    counts[52] = 6;
    const seen = [...myCards, ...game.discard_pile];
    if (game.wild_joker) seen.push(game.wild_joker);
    for (const c of seen) counts[cardIndex(c)]--;
    const out = [];
    counts.forEach((k, i) => {
        for (let j = 0; j < Math.max(0, k); j++) {
            out.push(i === 52 ? { rank: 'JOKER', suit: 'Joker' } : { rank: RANKS[Math.floor(i / 4)], suit: SUITS[i % 4] });
        }
    });
    return out;
}
