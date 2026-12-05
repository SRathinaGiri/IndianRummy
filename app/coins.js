// coins.js - Persistent gold-coin ledger (shared by the game and the statistics dashboard)
//
// Rules (v2.7, every player earns from their own hand - nobody ever loses coins):
//   * The winner earns 80 + 20 bonus = 100, doubled (200) for a joker-free declaration.
//   * Everyone else earns 80 minus their own card points (0 to 80).
//   * A wrong declaration: the declarer earns nothing (counted as 80 points); the others earn 80 - points.
// Coins, wins and records persist across sessions; every deal is independent (no fixed games).

const STORAGE_KEY = 'rummyCoinLedger';
const LEDGER_VERSION = 3;
const MAX_RECENT_DEALS = 50;

export const TITLES = [
    { min: 0,       name: 'Novice',             icon: '🃏' },
    { min: 1000,    name: 'Coin Collector',     icon: '🪙' },
    { min: 2500,    name: 'Sequence Seeker',    icon: '🔗' },
    { min: 5000,    name: 'Joker Hunter',       icon: '🎭' },
    { min: 10000,   name: 'Rummy Raja',         icon: '👑' },
    { min: 25000,   name: 'Rummy Maharaja',     icon: '🐘' },
    { min: 50000,   name: 'Rummy Samrat',       icon: '🏰' },
    { min: 100000,  name: 'Rummy Chakravarthy', icon: '🌞' },
    { min: 250000,  name: 'Legend of the Table', icon: '🌟' }
];

export function titleFor(coins) {
    let t = TITLES[0];
    for (const title of TITLES) if (coins >= title.min) t = title;
    return t;
}

export function nextTitle(coins) {
    return TITLES.find(t => t.min > coins) || null;
}

// Indian digit grouping: 1,23,456
export function formatCoins(n) {
    return Math.round(n || 0).toLocaleString('en-IN');
}

function emptyRecord() {
    return {
        coins: 0,
        deals: 0,            // deals played
        wins: 0,             // correct declarations
        jokerFreeWins: 0,    // correct declarations without any joker (2x coins)
        currentStreak: 0,    // consecutive deal wins right now
        bestStreak: 0,
        biggestWin: 0,       // most coins collected in one deal
        lastDeal: 0,         // coins collected in the most recent deal
        wrongDeclarations: 0,
        goldenRummies: 0,    // wins declared with a Golden Rummy (same card from all three decks)
        bonusCoins: 0,       // coins collected in deals where someone else declared wrongly
        pointsTotal: 0,      // card points over the deals counted below (lower is better)
        pointsDeals: 0       // deals counted in pointsTotal (from v2.7, when every player started earning)
    };
}

function safeStorage() {
    try { return window.localStorage; } catch (e) { return null; }
}

// The computer players' names (seat 1, 2, 3). Earlier versions called them "Computer 1/2/3".
export const COMPUTER_NAMES = ['Arjun', 'Meena', 'Karthik'];

export function loadLedger() {
    const store = safeStorage();
    let data = null;
    if (store) {
        try { data = JSON.parse(store.getItem(STORAGE_KEY) || 'null'); } catch (e) { data = null; }
    }
    if (!data || data.version !== LEDGER_VERSION) {
        data = { version: LEDGER_VERSION, totalDeals: 0, players: {}, recent: [] };
    }
    // Carry the old "Computer N" records (coins, wins, titles) over to the new names, once.
    COMPUTER_NAMES.forEach((name, i) => {
        const old = `Computer ${i + 1}`;
        if (data.players[old] && !data.players[name]) {
            data.players[name] = data.players[old];
            delete data.players[old];
            data.recent.forEach(d => {
                d.players = d.players.map(p => (p === old ? name : p));
                if (d.winner === old) d.winner = name;
                if (d.wrongDeclaration === old) d.wrongDeclaration = name;
            });
            data.migrated = true;
        }
    });
    if (data.migrated) { delete data.migrated; saveLedger(data); }
    return data;
}

export function saveLedger(ledger) {
    const store = safeStorage();
    if (!store) return;
    try { store.setItem(STORAGE_KEY, JSON.stringify(ledger)); } catch (e) { console.error('Could not save coins', e); }
}

/** Average card points per deal, one decimal, or '–' before any deal is counted. Lower is better. */
export function averagePoints(rec) {
    return rec.pointsDeals ? (rec.pointsTotal / rec.pointsDeals).toFixed(1) : '–';
}

export function getRecord(ledger, name) {
    if (!ledger.players[name]) ledger.players[name] = emptyRecord();
    // fill fields added in later versions
    ledger.players[name] = { ...emptyRecord(), ...ledger.players[name] };
    return ledger.players[name];
}

/**
 * Apply one finished deal to the ledger.
 * @param {object} ledger
 * @param {string[]} names - players at the table, in seat order
 * @param {object} result  - RummyGameLogic.lastRoundResult ({winnerIndex, penaltyPlayerIndex, delta, jokerFree, ...})
 * @returns {{ titleUps: Array<{name, from, to}> }}
 */
export function recordDeal(ledger, names, result) {
    const titleUps = [];
    ledger.totalDeals += 1;
    if (result.goldenRummy) ledger.goldenRummies = (ledger.goldenRummies || 0) + 1;
    names.forEach((name, i) => {
        const rec = getRecord(ledger, name);
        const before = titleFor(rec.coins);
        const gained = Math.max(0, result.delta[i] || 0);
        rec.deals += 1;
        rec.coins += gained;
        rec.lastDeal = gained;

        if (result.winnerIndex === i && result.penaltyPlayerIndex === null) {
            rec.wins += 1;
            if (result.jokerFree) rec.jokerFreeWins += 1;
            if (result.goldenRummy) rec.goldenRummies += 1;
            rec.currentStreak += 1;
            rec.bestStreak = Math.max(rec.bestStreak, rec.currentStreak);
        } else {
            rec.currentStreak = 0;
        }
        if (result.penaltyPlayerIndex === i) rec.wrongDeclarations += 1;
        if (result.penaltyPlayerIndex !== null && result.penaltyPlayerIndex !== i) rec.bonusCoins += gained;
        if (result.winnerIndex === i && result.penaltyPlayerIndex === null) rec.biggestWin = Math.max(rec.biggestWin, gained);
        if (Array.isArray(result.points)) { rec.pointsTotal += result.points[i] || 0; rec.pointsDeals += 1; }

        const after = titleFor(rec.coins);
        if (after.min > before.min) titleUps.push({ name, from: before, to: after });
    });

    ledger.recent.push({
        ts: Date.now(),
        players: [...names],
        winner: result.winnerIndex !== null ? names[result.winnerIndex] : null,
        wrongDeclaration: result.penaltyPlayerIndex !== null ? names[result.penaltyPlayerIndex] : null,
        coins: [...result.delta],
        points: Array.isArray(result.points) ? [...result.points] : null,
        jokerFree: !!result.jokerFree,
        goldenRummy: !!result.goldenRummy
    });
    if (ledger.recent.length > MAX_RECENT_DEALS) ledger.recent.splice(0, ledger.recent.length - MAX_RECENT_DEALS);
    return { titleUps };
}
