// Rules and coin tests run before every Android/Windows build. `npm test`
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'rummy-'));
for (const f of ['rummy-logic.js', 'coins.js']) copyFileSync(join(root, 'app', f), join(tmp, f.replace('.js', '.mjs')));
const { RummyGameLogic, Player } = await import(pathToFileURL(join(tmp, 'rummy-logic.mjs')));
const Coins = await import(pathToFileURL(join(tmp, 'coins.mjs')));

let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failed++; };
const probe = new RummyGameLogic(['p'], {});
const C = (r, s) => probe.deck.cards.find(c => c.rank === r && c.suit === s) || (r === 'JOKER' ? { rank: 'JOKER', suit: 'Joker', getPoints: () => 0 } : null);

const g = new RummyGameLogic(['You', 'Computer 1', 'Computer 2'], { hiddenJoker: false });
g.wild_joker = C('5', 'Clubs');
const W = g.players[0]; W.hasSeenJoker = true; W.hand = [];
W.melds = [[C('4','Diamonds'),C('5','Diamonds'),C('6','Diamonds')],[C('7','Hearts'),C('8','Hearts'),C('9','Hearts')],
    [C('K','Spades'),C('K','Hearts'),C('K','Clubs')],[C('2','Clubs'),C('3','Clubs'),C('4','Clubs'),C('5','Clubs')]];
check(g.validateDeclaration(W).isValid, 'declaration with wild rank used naturally is valid');
check(g.isJokerFreeDeclaration(W), 'wild rank used naturally counts as joker-free');
const W2 = new Player('x', true); W2.hasSeenJoker = true;
W2.melds = [[C('4','Diamonds'),C('5','Spades'),C('6','Diamonds')], ...W.melds.slice(1)];
check(!g.isJokerFreeDeclaration(W2), 'wild card substituting is not joker-free');

const L1 = g.players[1]; L1.hasSeenJoker = true;
L1.melds = [[C('A','Spades'),C('2','Spades'),C('3','Spades')]]; L1.hand = [C('K','Diamonds'),C('9','Spades'),C('5','Hearts')];
const L2 = g.players[2]; L2.hasSeenJoker = true;
L2.melds = [[C('Q','Hearts'),C('Q','Spades'),C('Q','Diamonds')]]; L2.hand = [C('3','Hearts')];
check(g.computeHandPoints(L1) === 19, 'loser deadwood ignores jokers (19)');
check(g.computeHandPoints(L2) === 33, 'no pure sequence: every card counts (33)');
g.scores = [0, 0, 0];
const r = g.calculateScores(0, null);
check(r.multiplier === 2 && r.delta.join() === '200,61,47', 'winner earns (80 + 20) x 2 joker-free; others earn 80 - own points');
check(r.points.join() === '0,19,33', 'each player\'s points are recorded');
const p = g.calculateScores(null, 1);
check(p.delta.join() === '80,0,47' && p.points[1] === 80, 'wrong declaration: declarer earns 0 (80 points); others earn 80 - own points');

const ledger = { version: 3, totalDeals: 0, players: {}, recent: [] };
Coins.getRecord(ledger, 'You').coins = 9950;
const names = ['You', 'Computer 1', 'Computer 2'];
let out = Coins.recordDeal(ledger, names, r);
check(ledger.players.You.coins === 10150 && out.titleUps[0]?.to.name === 'Rummy Raja', 'crossing 10,000 announces Rummy Raja');
Coins.recordDeal(ledger, names, r);
check(ledger.players.You.bestStreak === 2 && ledger.players.You.jokerFreeWins === 2, 'streak and joker-free wins tracked');
Coins.recordDeal(ledger, names, p);
check(ledger.players.You.currentStreak === 0 && ledger.players.You.bonusCoins === 80 && ledger.players['Computer 1'].wrongDeclarations === 1, 'wrong declaration ends streak, bonus coins counted');
check(ledger.players.You.biggestWin === 200 && ledger.players.You.lastDeal === 80, 'biggest deal win and last deal');
check(Coins.averagePoints(ledger.players.You) === '0.0' && Coins.averagePoints(ledger.players['Computer 1']) === '39.3', 'average points per deal (lower is better)');
check(Coins.formatCoins(1234567) === '12,34,567', 'Indian digit grouping');

const s = new RummyGameLogic(['a', 'b'], {});
const total = s.stock_pile.length + s.discard_pile.length;
s.discard_pile.push(...s.stock_pile.splice(0));
const top = s.discard_pile[s.discard_pile.length - 1];
check(!!s.takeFromStock() && s.discard_pile[0] === top && s.stock_pile.length === total - 2, 'empty stock is refilled from the discard pile');

// Golden Rummy statistic
{
    const gg = new RummyGameLogic(['You', 'Arjun'], { hiddenJoker: false });
    // Fixed cards and wild joker: taking them from the shuffled deck made this test fail now and then
    gg.wild_joker = C('6', 'Diamonds');
    const three = [C('9', 'Clubs'), C('9', 'Clubs'), C('9', 'Clubs')];
    const W2 = gg.players[0]; W2.hand = [];
    W2.melds = [three, [C('7','Hearts'),C('8','Hearts'),C('9','Hearts')], [C('K','Spades'),C('K','Hearts'),C('K','Diamonds')], [C('2','Spades'),C('3','Spades'),C('4','Spades'),C('5','Spades')]];
    gg.players[1].hand = [C('Q','Hearts')]; gg.players[1].melds = [];
    const rr = gg.calculateScores(0, null);
    check(rr.goldenRummy === true && gg.validateDeclaration(W2).isValid, 'Golden Rummy win detected');
    const L = { version: 3, totalDeals: 0, players: {}, recent: [] };
    Coins.recordDeal(L, ['You', 'Arjun'], rr);
    check(L.players.You.goldenRummies === 1 && L.goldenRummies === 1 && L.recent[0].goldenRummy, 'Golden Rummy counted per player and for the table');
    const jk = gg.deck.cards.filter(c => c.rank === 'JOKER').slice(0, 3);
    check(!gg.hasGoldenRummy({ melds: [jk] }), 'three printed jokers are not a Golden Rummy');
}

{
    // Auto arrange: the exact arranger never leaves more points than the greedy one, and uses a joker for a new sequence.
    let worse = 0;
    for (let seed = 1; seed <= 200; seed++) {
        let a = seed; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const real = Math.random; Math.random = rnd;
        const ga = new RummyGameLogic(['a', 'b'], { hiddenJoker: false });
        Math.random = real;
        const pa = ga.players[0]; pa.hasSeenJoker = true;
        const cards = []; for (let k = 0; k < 14; k++) cards.push(ga.deck.deal());
        pa.hand = [...cards]; pa.melds = []; pa.arranger = 'greedy'; ga.autoMeld(pa); const pg = ga.computeHandPoints(pa);
        pa.hand = [...cards]; pa.melds = []; pa.arranger = 'best'; ga.autoMeld(pa); const pb = ga.computeHandPoints(pa);
        if (pb > pg) worse++;
    }
    check(worse === 0, 'exact arranger never leaves more points than the greedy one (200 hands)');
    const ga = new RummyGameLogic(['a'], { hiddenJoker: false });
    ga.wild_joker = C('2', 'Clubs');
    const pa = ga.players[0]; pa.hasSeenJoker = true;
    pa.melds = [[C('5','Hearts'), C('6','Hearts'), C('7','Hearts')], [C('K','Spades'), C('K','Hearts'), C('K','Clubs')]];
    pa.hand = [C('J','Diamonds'), C('Q','Diamonds'), C('2','Spades'), C('9','Spades'), C('4','Clubs'), C('3','Diamonds'), C('8','Clubs')];
    ga.autoMeld(pa);
    const seqs = pa.melds.filter(m => ga._validateRun(m, pa)).length;
    check(seqs === 2 && ga.computeHandPoints(pa) === 24, 'auto arrange uses the joker for a second sequence (J Q + joker)');
}

{
    // Hidden joker: a pure sequence in the dealt 13 cards gives the right to see the joker at once.
    const g = new RummyGameLogic(['You', 'AI'], { hiddenJoker: true });
    g.wild_joker = C('9', 'Clubs');
    const [h, a] = g.players;
    h.hand = [C('4','Hearts'), C('5','Hearts'), C('6','Hearts'), C('K','Spades'), C('2','Clubs'), C('8','Diamonds'), C('J','Clubs'), C('3','Spades'), C('Q','Hearts'), C('7','Clubs'), C('A','Diamonds'), C('10','Spades'), C('5','Clubs')];
    a.hand = [C('4','Hearts'), C('6','Spades'), C('8','Hearts'), C('K','Clubs'), C('2','Diamonds'), C('J','Diamonds'), C('3','Clubs'), C('Q','Spades'), C('7','Hearts'), C('A','Clubs'), C('10','Hearts'), C('5','Diamonds'), C('9','Spades')];
    h.melds = []; a.melds = []; h.canRevealJoker = false; a.canRevealJoker = false;
    g.grantInitialJokerReveal();
    check(h.canRevealJoker === true && a.canRevealJoker === false, 'pure sequence in the dealt hand allows seeing the joker before the first discard');
}

{
    // Your 21 Dec hand: the open 9C completes 9-9-9-9 and frees 3H 4H + joker 5H and K K + joker 5D.
    // Assist (and the AI) must take it and declare instead of drawing from the closed pile.
    const g = new RummyGameLogic(['You', 'AI'], { hiddenJoker: false, aiDifficulty: 'master' });
    g.wild_joker = C('5', 'Diamonds');
    const p = g.players[0]; p.hasSeenJoker = true; p.melds = [];
    p.hand = [C('10','Diamonds'), C('J','Diamonds'), C('Q','Diamonds'), C('K','Diamonds'), C('5','Hearts'), C('5','Diamonds'),
              C('10','Clubs'), C('K','Clubs'), C('9','Hearts'), C('9','Diamonds'), C('9','Spades'), C('3','Hearts'), C('4','Hearts')];
    g.discard_pile = [C('9','Clubs')];
    const adv = g.adviseHand(p, null, true);
    check(adv.draw && adv.draw.take && adv.draw.declare, 'Assist takes an open card that lets you declare at once');
    const ai = g.players[1]; ai.isAi = true; ai.hasSeenJoker = true; ai.melds = []; ai.hand = [...p.hand];
    g.discard_pile = [C('9','Clubs')]; g.current_player_index = 1; g.turn_state = 'DRAW';
    const r = g.executeAiTurn();
    check(r.source === 'discard' && r.declared, 'Master AI takes a winning open card and declares');
}

if (failed) { console.error(`${failed} test(s) failed`); process.exit(1); }
console.log('All tests passed');
