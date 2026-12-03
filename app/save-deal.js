// save-deal.js - keeps the deal in progress in localStorage, so closing the app does not start a new deal.
// The whole game object is stored as a graph: every card, player, array and object gets an id, so a card
// that sits in two places (the discard pile and the discard history, say) is still one card when it comes back.
import { RummyGameLogic, Player, Card, Deck } from './rummy-logic.js';

const KEY = 'rummyDealInProgress';
const VERSION = 1;
const CLASSES = { Card, Deck, Player, RummyGameLogic };

function encode(root) {
    const ids = new Map();
    const table = [];
    const enc = (v) => {
        if (v === null || typeof v !== 'object') {
            if (typeof v === 'function' || v === undefined) return { $u: 1 };
            return v;
        }
        if (ids.has(v)) return { $r: ids.get(v) };
        const id = table.length;
        ids.set(v, id);
        const entry = {};
        table.push(entry);
        if (Array.isArray(v)) {
            entry.t = 'A';
            entry.v = v.map(enc);
        } else if (v instanceof Map) {
            entry.t = 'M';
            entry.v = [...v.entries()].map(([k, x]) => [enc(k), enc(x)]);
        } else {
            const cls = Object.keys(CLASSES).find(n => v.constructor === CLASSES[n]);
            if (!cls && Object.getPrototypeOf(v) !== Object.prototype) return { $u: 1 }; // e.g. a trained policy object
            entry.t = cls || 'O';
            entry.v = {};
            for (const k of Object.keys(v)) {
                if (k.startsWith('_')) continue; // per-turn scratch state
                entry.v[k] = enc(v[k]);
            }
        }
        return { $r: id };
    };
    const rootRef = enc(root);
    return { version: VERSION, root: rootRef, table };
}

function decode(data) {
    const made = new Array(data.table.length);
    const build = (id) => {
        if (made[id]) return made[id];
        const e = data.table[id];
        let obj;
        if (e.t === 'A') obj = [];
        else if (e.t === 'M') obj = new Map();
        else if (e.t === 'O') obj = {};
        else obj = Object.create(CLASSES[e.t].prototype);
        made[id] = obj;
        if (e.t === 'A') e.v.forEach(x => obj.push(dec(x)));
        else if (e.t === 'M') e.v.forEach(([k, x]) => obj.set(dec(k), dec(x)));
        else for (const k of Object.keys(e.v)) { const x = dec(e.v[k]); if (x !== undefined) obj[k] = x; }
        return obj;
    };
    const dec = (x) => {
        if (x === null || typeof x !== 'object') return x;
        if (x.$u) return undefined;
        return build(x.$r);
    };
    return dec(data.root);
}

// state: { game, controller: { ...plain fields that may hold cards } }
export function saveDeal(state) {
    try {
        const text = JSON.stringify(encode(state));
        if (text !== saveDeal.last) {
            localStorage.setItem(KEY, text);
            saveDeal.last = text;
        }
    } catch (e) { /* storage full or unavailable: the deal just will not survive a restart */ }
}

export function loadDeal() {
    try {
        const text = localStorage.getItem(KEY);
        if (!text) return null;
        const data = JSON.parse(text);
        if (data.version !== VERSION) return null;
        const state = decode(data);
        if (!state || !(state.game instanceof RummyGameLogic) || state.game.turn_state === 'ROUND_OVER') return null;
        return state;
    } catch (e) {
        return null;
    }
}

export function clearDeal() {
    saveDeal.last = null;
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
}
