// dashboard.js - renders statistics dashboard with simple pie charts

document.addEventListener('DOMContentLoaded', () => {
    const stats = calculateStats();
    updateScorecards(stats);
    drawCharts(stats);

    const homeBtn = document.getElementById('dashboard-home-btn');
    const newGameBtn = document.getElementById('dashboard-new-game-btn');

    if (homeBtn) {
        homeBtn.addEventListener('click', () => {
            localStorage.removeItem('rummyAutoStart');
            window.location.href = 'index.html';
        });
    }

    if (newGameBtn) {
        newGameBtn.addEventListener('click', () => {
            localStorage.setItem('rummyAutoStart', 'true');
            window.location.href = 'index.html';
        });
    }
});

// Games saved with scoringVersion 2 use "winner collects" scoring (highest total wins).
// Older games used "lowest total wins"; they still count for games/rounds won and lost.
const SCORING_VERSION = 2;

function tallyGame(game, isComplete, acc) {
    const isNew = game.scoringVersion === SCORING_VERSION;
    acc.gamesPlayed += 1;
    acc.roundsPlayed += game.round || 0;
    const wins = Array.isArray(game.wins) ? (game.wins[0] || 0) : 0;
    acc.roundsWon += wins;
    acc.roundsLost += Array.isArray(game.losses) ? (game.losses[0] || 0) : Math.max(0, (game.round || 0) - wins);
    if (isNew && Array.isArray(game.doubleWins)) acc.doubleWins += game.doubleWins[0] || 0;

    if (Array.isArray(game.scores)) {
        const playerScore = game.scores[0] || 0;
        if (isNew) {
            acc.playerPoints += playerScore;
            acc.otherPoints += game.scores.slice(1).reduce((a, b) => a + b, 0);
        }
        if (isComplete) {
            const best = isNew ? Math.max(...game.scores) : Math.min(...game.scores);
            if (playerScore === best) acc.gamesWon += 1;
            else acc.gamesLost += 1;
        }
    }
}

function calculateStats() {
    const acc = {
        gamesPlayed: 0, roundsPlayed: 0, gamesWon: 0, gamesLost: 0,
        roundsWon: 0, roundsLost: 0, doubleWins: 0, playerPoints: 0, otherPoints: 0
    };

    const rawHistory = localStorage.getItem('rummyGameHistory');
    if (rawHistory) {
        try {
            JSON.parse(rawHistory).forEach(game => tallyGame(game, true, acc));
        } catch (e) {
            console.error('Failed to parse saved game history', e);
        }
    }

    const rawCurrent = localStorage.getItem('rummyScoreHistory');
    if (rawCurrent) {
        try {
            tallyGame(JSON.parse(rawCurrent), false, acc); // game in progress: not yet won or lost
        } catch (e) {
            console.error('Failed to parse current game stats', e);
        }
    }
    return acc;
}

function updateScorecards(s) {
    document.getElementById('games-played').textContent = s.gamesPlayed;
    document.getElementById('games-won').textContent = s.gamesWon;
    document.getElementById('games-lost').textContent = s.gamesLost;
    document.getElementById('rounds-played').textContent = s.roundsPlayed;
    document.getElementById('rounds-won').textContent = s.roundsWon;
    document.getElementById('rounds-lost').textContent = s.roundsLost;
    document.getElementById('double-wins').textContent = s.doubleWins;
    document.getElementById('player-points').textContent = s.playerPoints;
    document.getElementById('other-points').textContent = s.otherPoints;
}

function drawCharts(stats) {
    drawPieChart('gameChart', 'gameChart-legend', ['Won', 'Lost'], [stats.gamesWon, stats.gamesLost], ['#4CAF50', '#F44336']);
    drawPieChart('roundChart', 'roundChart-legend', ['Won', 'Lost'], [stats.roundsWon, stats.roundsLost], ['#2196F3', '#FFC107']);
}

function drawPieChart(canvasId, legendId, labels, values, colors) {
    const canvas = document.getElementById(canvasId);
    const ctx = canvas.getContext('2d');
    const total = values.reduce((a, b) => a + b, 0);
    let startAngle = -Math.PI / 2;
    const radius = Math.min(canvas.width, canvas.height) / 2 - 10;

    for (let i = 0; i < values.length; i++) {
        const sliceAngle = total ? (2 * Math.PI * values[i]) / total : 0;
        ctx.beginPath();
        ctx.moveTo(canvas.width / 2, canvas.height / 2);
        ctx.arc(canvas.width / 2, canvas.height / 2, radius, startAngle, startAngle + sliceAngle);
        ctx.closePath();
        ctx.fillStyle = colors[i];
        ctx.fill();

        const midAngle = startAngle + sliceAngle / 2;
        const labelX = canvas.width / 2 + Math.cos(midAngle) * (radius * 0.6);
        const labelY = canvas.height / 2 + Math.sin(midAngle) * (radius * 0.6);
        const percent = total ? Math.round((values[i] / total) * 100) : 0;
        ctx.fillStyle = '#000';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(percent + '%', labelX, labelY);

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
