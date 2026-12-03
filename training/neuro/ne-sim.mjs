// ne-sim.mjs - duplicate matches between a NeuroPolicy and Master (same cards, every seat).
import { RummyGameLogic, MASTER_AI_WEIGHTS, mulberry32 } from '../sim.mjs';
import { NeuroPolicy } from './neuro-policy.mjs';

export function playDealNE({ seed, seats, params, maxTurns = 400 }) {
    const realRandom = Math.random;
    Math.random = mulberry32(seed);
    try {
        const n = seats.length;
        const game = new RummyGameLogic(Array.from({ length: n }, (_, i) => `P${i}`), { hiddenJoker: true, aiDifficulty: 'hard' });
        game.players.forEach((p, i) => {
            p.isAi = true;
            p.aiWeights = MASTER_AI_WEIGHTS;
            if (seats[i] === 'ne') {
                p.aiPolicy = new NeuroPolicy(params);
                if (process.env.NE_ARRANGER) p.aiPolicy.arranger = process.env.NE_ARRANGER; // e.g. 'best' (eval-arranger.mjs)
            }
        });
        for (let k = 0; k < 13; k++) game.players.forEach(p => p.addCards([game.deck.deal()]));
        game.turn_state = 'DRAW';
        game.current_player_index = seed % n;
        for (let turn = 1; turn <= maxTurns; turn++) {
            const r = game.executeAiTurn();
            if (r.declared) {
                const w = game.current_player_index;
                game.playerDiscardCard(r.discarded);
                game.endRound(w, null);
                return { coins: game.lastRoundResult.delta.slice(), winner: w, jokerFree: game.lastRoundResult.jokerFree };
            }
            if (r.discarded) game.playerDiscardCard(r.discarded);
            game.nextTurn();
        }
        return { coins: new Array(n).fill(0), winner: null, jokerFree: false };
    } finally {
        Math.random = realRandom;
    }
}

export function duplicateNE({ params, seeds, players = 3 }) {
    const edges = []; let wins = 0, deals = 0, jokerFreeWins = 0, stalled = 0;
    for (const seed of seeds) {
        let edge = 0;
        for (let seat = 0; seat < players; seat++) {
            const seats = Array.from({ length: players }, (_, i) => (i === seat ? 'ne' : 'master'));
            const r = playDealNE({ seed, seats, params });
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
