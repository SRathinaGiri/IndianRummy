// coin-fx.js - Gold coin animations (coins flying from the players who handed over points
// to the player who collects them) and the title-up celebration. Pure DOM + Web Animations,
// no images or external assets, so it works offline and inside the Android/Windows apps.

let audioCtx = null;
let lastClink = 0;

function clink() {
    const now = performance.now();
    if (now - lastClink < 55) return; // keep a fast shower from turning into noise
    lastClink = now;
    try {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        const t = audioCtx.currentTime;
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.18, t + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        gain.connect(audioCtx.destination);
        [2093, 3136].forEach((freq, i) => {
            const osc = audioCtx.createOscillator();
            osc.type = i === 0 ? 'triangle' : 'sine';
            osc.frequency.setValueAtTime(freq * (0.97 + Math.random() * 0.06), t);
            osc.connect(gain);
            osc.start(t);
            osc.stop(t + 0.23);
        });
    } catch (e) { /* audio is optional */ }
}

function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function makeCoin(x, y) {
    const coin = document.createElement('div');
    coin.className = 'fx-coin';
    coin.style.left = `${x}px`;
    coin.style.top = `${y}px`;
    document.body.appendChild(coin);
    return coin;
}

/**
 * @param {object} opts
 *   strip       - element holding .coin-chip[data-index] children
 *   transfers   - [{from, to, amount}]  (amount = coins collected by `to` because of `from`)
 *   startTotals - coin totals before the deal, per seat
 *   multiplier  - 2 for a joker-free win
 *   winnerIndex - seat of the winner (null for a wrong declaration)
 *   fast        - shorter animation (Fast Mode)
 *   muted       - no clink sound
 *   format      - number formatter
 * @returns {{ skip: Function, done: Promise<void> }}
 */
export function playCoinShower(opts) {
    const { strip, transfers, startTotals, multiplier = 1, winnerIndex = null, fast = false, muted = false, format = String } = opts;
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const quick = fast || reduceMotion;
    const chips = [...strip.querySelectorAll('.coin-chip')];
    const chipAt = i => chips.find(c => Number(c.dataset.index) === i);
    const totals = [...startTotals];
    const gained = new Array(startTotals.length).fill(0);
    const finalTotals = [...startTotals];
    transfers.forEach(t => { finalTotals[t.to] += t.amount; });

    const live = new Set();
    let finished = false;
    let resolveDone;
    const done = new Promise(r => { resolveDone = r; });

    const paint = (i) => {
        const chip = chipAt(i);
        if (!chip) return;
        chip.querySelector('.chip-count').textContent = format(totals[i]);
        if (gained[i] > 0) chip.querySelector('.chip-gain').textContent = `+${format(gained[i])}`;
    };

    const finish = () => {
        if (finished) return;
        finished = true;
        live.forEach(a => { try { a.cancel(); } catch (e) {} });
        document.querySelectorAll('.fx-coin').forEach(c => c.remove());
        finalTotals.forEach((v, i) => { totals[i] = v; gained[i] = v - startTotals[i]; paint(i); });
        if (multiplier > 1 && winnerIndex !== null && chipAt(winnerIndex)) {
            const badge = document.createElement('div');
            badge.className = 'double-badge';
            badge.textContent = '×2 Joker-free!';
            chipAt(winnerIndex).appendChild(badge);
        }
        transfers.forEach(t => chipAt(t.to)?.classList.add('collected'));
        resolveDone();
    };

    // Mark who handed over points
    transfers.forEach(t => { if (t.from !== 'pot') chipAt(t.from)?.classList.add('giver'); });

    if (!transfers.length || !chips.length) { finish(); return { skip: finish, done }; }

    const flight = quick ? 520 : 1000;
    const stagger = quick ? 35 : 85;
    const perTransferGap = quick ? 120 : 420;
    let pending = 0;
    let startAt = quick ? 150 : 600; // let the screen settle first

    transfers.forEach((t) => {
        // from: a player's index, or 'pot' for coins that come from the table (the middle, above the chips)
        const from = t.from === 'pot' ? null : chipAt(t.from);
        const to = chipAt(t.to);
        if ((!from && t.from !== 'pot') || !to || t.amount <= 0) return;
        const nCoins = Math.max(3, Math.min(quick ? 8 : 16, Math.ceil(t.amount / 8)));
        const share = Math.floor(t.amount / nCoins);
        for (let k = 0; k < nCoins; k++) {
            const value = k === nCoins - 1 ? t.amount - share * (nCoins - 1) : share;
            pending++;
            const delay = startAt + k * stagger;
            setTimeout(() => {
                if (finished) return;
                const a = from ? centerOf(from) : (() => { const r = strip.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 30 }; })();
                const b = centerOf(to);
                const coin = makeCoin(a.x, a.y);
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const lift = -60 - Math.random() * 50;
                const wobble = (Math.random() - 0.5) * 40;
                const anim = coin.animate([
                    { transform: 'translate(-50%, -50%) scale(0.6) rotateY(0deg)', opacity: 0 },
                    { transform: `translate(calc(-50% + ${dx * 0.5 + wobble}px), calc(-50% + ${dy * 0.5 + lift}px)) scale(1.15) rotateY(540deg)`, opacity: 1, offset: 0.5 },
                    { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.8) rotateY(1080deg)`, opacity: 1 }
                ], { duration: flight, easing: 'cubic-bezier(.45,.05,.4,1)' });
                live.add(anim);
                anim.onfinish = () => {
                    live.delete(anim);
                    coin.remove();
                    if (finished) return;
                    totals[t.to] += value;
                    gained[t.to] += value;
                    paint(t.to);
                    to.classList.remove('bump');
                    void to.offsetWidth; // restart the CSS bump
                    to.classList.add('bump');
                    if (!muted) clink();
                    pending--;
                    if (pending === 0) finish();
                };
            }, delay);
        }
        startAt += nCoins * stagger + perTransferGap;
    });

    return { skip: finish, done };
}

/** Big banner + coin burst when a player reaches a new title. */
export function celebrateTitle(container, titleUp, withBurst = true) {
    const overlay = document.createElement('div');
    overlay.className = 'title-celebration';
    const who = titleUp.name === 'You' ? 'You are now' : `${titleUp.name} is now`;
    overlay.innerHTML = `<div class="title-card"><div class="title-icon">${titleUp.to.icon}</div>
        <div class="title-who">${who}</div><div class="title-name">${titleUp.to.name}</div></div>`;
    container.appendChild(overlay);
    if (withBurst) {
        const r = overlay.getBoundingClientRect();
        for (let i = 0; i < 28; i++) {
            const coin = makeCoin(r.left + r.width / 2, r.top + r.height / 2);
            const angle = Math.random() * Math.PI * 2;
            const dist = 120 + Math.random() * 220;
            coin.animate([
                { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 1 },
                { transform: `translate(calc(-50% + ${Math.cos(angle) * dist}px), calc(-50% + ${Math.sin(angle) * dist + 120}px)) scale(1) rotateY(720deg)`, opacity: 0 }
            ], { duration: 1400 + Math.random() * 600, easing: 'cubic-bezier(.2,.6,.4,1)' }).onfinish = () => coin.remove();
        }
    }
    overlay.addEventListener('click', () => overlay.remove());
    setTimeout(() => overlay.remove(), 3200);
}
