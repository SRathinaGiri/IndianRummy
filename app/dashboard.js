// dashboard.js - Gold-coin statistics (reads the ledger kept by coins.js)
import { averagePoints, loadLedger, getRecord, titleFor, nextTitle, formatCoins, TITLES } from './coins.js';

document.addEventListener('DOMContentLoaded', () => {
    const ledger = loadLedger();
    const you = getRecord(ledger, 'You');

    renderTitle(you);
    renderCards(you);
    document.getElementById('golden-all').textContent =
        `wins with the same card from all 3 decks · ${formatCoins(ledger.goldenRummies || 0)} at your table so far (anyone)`;
    renderLeaderboard(ledger);
    drawPieChart('dealChart', 'dealChart-legend', ['Won', 'Joker-free won', 'Not won'],
        [you.wins - you.jokerFreeWins, you.jokerFreeWins, Math.max(0, you.deals - you.wins)],
        ['#4CAF50', '#FFD700', '#F44336']);
    drawRecent(ledger);
    renderLadder(you.coins);

    document.getElementById('dashboard-home-btn').addEventListener('click', () => {
        try { localStorage.removeItem('rummyAutoStart'); } catch (e) {}
        window.location.href = 'index.html';
    });
    document.getElementById('dashboard-new-game-btn').addEventListener('click', () => {
        try { localStorage.setItem('rummyAutoStart', 'true'); } catch (e) {}
        window.location.href = 'index.html';
    });
});

function renderTitle(rec) {
    const t = titleFor(rec.coins);
    const next = nextTitle(rec.coins);
    const el = document.getElementById('title-banner');
    if (!next) {
        el.innerHTML = `${t.icon} <b>${t.name}</b> - the highest title!`;
        return;
    }
    const pct = Math.min(100, Math.round(((rec.coins - t.min) / (next.min - t.min)) * 100));
    el.innerHTML = `${t.icon} <b>${t.name}</b>
        <div class="progress"><div style="width:${pct}%"></div></div>
        <small>${formatCoins(next.min - rec.coins)} coins to ${next.icon} ${next.name}</small>`;
}

function renderCards(rec) {
    const set = (id, v) => { document.getElementById(id).textContent = v; };
    const winPct = rec.deals ? Math.round((rec.wins / rec.deals) * 100) : 0;
    set('coins', formatCoins(rec.coins));
    set('deals', formatCoins(rec.deals));
    set('wins', `${formatCoins(rec.wins)} (${winPct}%)`);
    set('joker-free-wins', formatCoins(rec.jokerFreeWins));
    set('best-streak', rec.currentStreak > 1 ? `${rec.bestStreak} (now ${rec.currentStreak}🔥)` : rec.bestStreak);
    set('biggest-win', formatCoins(rec.biggestWin));
    set('last-deal', rec.lastDeal ? `+${formatCoins(rec.lastDeal)}` : '0');
    set('bonus-coins', formatCoins(rec.bonusCoins));
    set('golden-rummies', formatCoins(rec.goldenRummies));
    set('avg-points', averagePoints(rec));
}

function renderLeaderboard(ledger) {
    const table = document.getElementById('leaderboard');
    const rows = Object.keys(ledger.players).map(name => ({ name, rec: getRecord(ledger, name) }))
        .sort((a, b) => b.rec.coins - a.rec.coins);
    table.innerHTML = '<thead><tr><th>#</th><th>Player</th><th>Title</th><th>🪙 Coins</th><th>Avg Points</th><th>Wins</th><th>Joker-free</th><th>Golden</th><th>Best Streak</th><th>Biggest Win</th></tr></thead>';
    const tbody = document.createElement('tbody');
    if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="10">No deals played yet. Play a deal to start collecting coins!</td></tr>';
    }
    rows.forEach(({ name, rec }, i) => {
        const t = titleFor(rec.coins);
        const tr = tbody.insertRow();
        if (name === 'You') tr.className = 'you-row';
        [i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1, name, `${t.icon} ${t.name}`, formatCoins(rec.coins), averagePoints(rec),
            `${rec.wins} / ${rec.deals}`, rec.jokerFreeWins, rec.goldenRummies, rec.bestStreak, formatCoins(rec.biggestWin)]
            .forEach(v => { tr.insertCell().textContent = v; });
    });
    table.appendChild(tbody);
}

function renderLadder(coins) {
    const el = document.getElementById('title-ladder');
    el.innerHTML = TITLES.map(t =>
        `<div class="title-step ${coins >= t.min ? 'reached' : ''}">${t.icon} ${t.name}<br><small>🪙 ${formatCoins(t.min)}</small></div>`).join('');
}

function drawRecent(ledger) {
    const canvas = document.getElementById('recentChart');
    const ctx = canvas.getContext('2d');
    const deals = ledger.recent.filter(d => d.players.includes('You')).slice(-20);
    const values = deals.map(d => d.coins[d.players.indexOf('You')] || 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = '13px sans-serif';
    ctx.textAlign = 'center';
    if (!values.length) { ctx.fillText('No deals yet', canvas.width / 2, canvas.height / 2); return; }
    const max = Math.max(...values, 1);
    const pad = 24;
    const slot = (canvas.width - pad * 2) / 20;
    values.forEach((v, i) => {
        const h = (v / max) * (canvas.height - pad * 2);
        const x = pad + i * slot + slot * 0.15;
        const y = canvas.height - pad - h;
        ctx.fillStyle = deals[i].jokerFree && deals[i].winner === 'You' ? '#FFD700' : v > 0 ? '#4CAF50' : 'rgba(255,255,255,0.25)';
        ctx.fillRect(x, v > 0 ? y : canvas.height - pad - 2, slot * 0.7, v > 0 ? h : 2);
        if (v > 0) { ctx.fillStyle = '#fff'; ctx.fillText(String(v), x + slot * 0.35, y - 4); }
    });
    ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(pad, canvas.height - pad); ctx.lineTo(canvas.width - pad, canvas.height - pad); ctx.stroke();
}

function drawPieChart(canvasId, legendId, labels, values, colors) {
    const canvas = document.getElementById(canvasId);
    const ctx = canvas.getContext('2d');
    const total = values.reduce((a, b) => a + b, 0);
    let startAngle = -Math.PI / 2;
    const radius = Math.min(canvas.width, canvas.height) / 2 - 10;
    if (!total) {
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.beginPath(); ctx.arc(canvas.width / 2, canvas.height / 2, radius, 0, Math.PI * 2); ctx.stroke();
    }
    for (let i = 0; i < values.length; i++) {
        const sliceAngle = total ? (2 * Math.PI * values[i]) / total : 0;
        if (!sliceAngle) continue;
        ctx.beginPath();
        ctx.moveTo(canvas.width / 2, canvas.height / 2);
        ctx.arc(canvas.width / 2, canvas.height / 2, radius, startAngle, startAngle + sliceAngle);
        ctx.closePath();
        ctx.fillStyle = colors[i];
        ctx.fill();
        const midAngle = startAngle + sliceAngle / 2;
        ctx.fillStyle = '#000';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(Math.round((values[i] / total) * 100) + '%',
            canvas.width / 2 + Math.cos(midAngle) * radius * 0.6, canvas.height / 2 + Math.sin(midAngle) * radius * 0.6);
        startAngle += sliceAngle;
    }
    const legend = document.getElementById(legendId);
    legend.innerHTML = '';
    labels.forEach((label, i) => {
        const item = document.createElement('div');
        item.innerHTML = `<span style="background:${colors[i]};"></span>${label}`;
        legend.appendChild(item);
    });
}
