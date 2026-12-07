// ui.js - Handles DOM events, button clicks, and screen updates
export function initializeUI(App) {
    const Elements = {
        sortButton: document.getElementById('sortButton'),
        autoButton: document.getElementById('autoButton'),
        meldButton: document.getElementById('meldButton'),
        discardButton: document.getElementById('discardButton'),
        declareButton: document.getElementById('declareButton'),
        revealJokerButton: document.getElementById('revealJokerButton'),
        settingsScreen: document.getElementById('settings-screen'),
        gameContainer: document.getElementById('game-container'),
        startGameBtn: document.getElementById('start-game-btn'),
        showStatsBtn: document.getElementById('show-stats-btn'),
        nextRoundBtn: document.getElementById('next-round-btn'),
        scoreboardHomeBtn: document.getElementById('scoreboard-home-btn'),
        continueToScoreboardBtn: document.getElementById('continue-to-scoreboard-btn'),
        scoreboardScreen: document.getElementById('scoreboard-screen'),
        showdownScreen: document.getElementById('showdown-screen'),
        debugArea: document.getElementById('debug-area'),
    };

    Elements.startGameBtn.addEventListener('click', () => {
        Elements.startGameBtn.disabled = true;
        Elements.startGameBtn.textContent = 'Starting...';

        // Wait for image if needed, else start immediately
        if (!App.assets.cardSpritesheet.complete || App.assets.cardSpritesheet.naturalHeight === 0) {
            const checkLoad = setInterval(() => {
                if (App.assets.cardSpritesheet.complete && App.assets.cardSpritesheet.naturalHeight !== 0) {
                    clearInterval(checkLoad);
                    Elements.startGameBtn.disabled = false;
                    Elements.startGameBtn.textContent = 'Start Game';
                    App.startGame();
                }
            }, 100);
        } else {
            Elements.startGameBtn.disabled = false;
            Elements.startGameBtn.textContent = 'Start Game';
            App.startGame();
        }
    });
    document.getElementById('how-to-play-btn').addEventListener('click', () => {
        window.location.href = 'how-to-play.html';
    });
    Elements.showStatsBtn.addEventListener('click', () => {
        window.location.href = 'dashboard.html';
    });
    Elements.nextRoundBtn.addEventListener('click', () => App.handleNextRound());
    Elements.scoreboardHomeBtn.addEventListener('click', () => App.handleScoreboardHome());
    Elements.sortButton.addEventListener('click', () => App.handleSort());
    Elements.autoButton.addEventListener('click', () => App.openAssist());
    document.getElementById('assist-keep').addEventListener('click', () => App.closeAssist(false));
    document.getElementById('assist-use').addEventListener('click', () => App.closeAssist(true));
    Elements.meldButton.addEventListener('click', () => App.handleMeld());
    Elements.discardButton.addEventListener('click', () => App.handleDiscard());
    Elements.declareButton.addEventListener('click', () => App.handleDeclare());
    document.getElementById('confirm-declare-yes').addEventListener('click', () => App.closeDeclareConfirm(true));
    document.getElementById('confirm-declare-no').addEventListener('click', () => App.closeDeclareConfirm(false));
    Elements.revealJokerButton.addEventListener('click', () => App.handleRevealJoker());
    Elements.continueToScoreboardBtn.addEventListener('click', () => App.handleContinueToScoreboard());
    document.getElementById('showdown-next-btn').addEventListener('click', () => App.handleShowdownNextDeal());
    document.getElementById('showdown-home-btn').addEventListener('click', () => App.handleShowdownHome());

    return Elements;
}

export function updateButtons(App) {
    if (!App.game) return;
    const { game, humanPlayer, Elements } = App;
    const isMyTurn = !game.players[game.current_player_index].isAi && !App.isAnimating;
    const totalCardsInHand = humanPlayer.hand.length;
    const selectionSize = humanPlayer.selectedIndices.length;

    if (App.pendingAiDeclaration) {
        Elements.sortButton.disabled = App.isAnimating;
        Elements.autoButton.disabled = App.isAnimating;
        Elements.meldButton.disabled = selectionSize < 3 || App.isAnimating;
        Elements.discardButton.disabled = true;
        Elements.declareButton.disabled = App.isAnimating;
        Elements.declareButton.textContent = 'Show';
        Elements.revealJokerButton.disabled = true;
        return;
    }

    Elements.declareButton.textContent = 'Declare';

    Elements.sortButton.disabled = App.isAnimating;
    Elements.autoButton.disabled = App.isAnimating;
    Elements.meldButton.disabled = !(isMyTurn && game.turn_state === 'ACTION' && selectionSize >= 3);
    Elements.discardButton.disabled = !(isMyTurn && game.turn_state === 'ACTION' && (totalCardsInHand + humanPlayer.melds.flat().length) === 14 && selectionSize === 1);
    // Active as soon as the player has drawn (14 cards); pressing it asks which card to throw and for confirmation.
    Elements.declareButton.disabled = App.confirmOpen || !(isMyTurn && game.turn_state === 'ACTION' && (totalCardsInHand + humanPlayer.melds.flat().length) === 14);
    
    Elements.revealJokerButton.style.display = game.settings.hiddenJoker ? 'inline-block' : 'none';
    // The right to see the joker comes from holding a pure sequence (arranged or not) and is kept once earned.
    if (isMyTurn && game.turn_state === 'DRAW' && game.settings.hiddenJoker && !humanPlayer.hasSeenJoker && !humanPlayer.canRevealJoker) {
        const key = game.current_player_index + '|' + [...humanPlayer.hand, ...humanPlayer.melds.flat()].map(c => c.rank + c.suit[0]).sort().join(',');
        if (App.revealCheckKey !== key) { App.revealCheckKey = key; game.updateJokerRevealRight(humanPlayer); }
    }
    Elements.revealJokerButton.disabled = !(isMyTurn && game.turn_state === 'DRAW' && humanPlayer.canRevealJoker && !humanPlayer.hasSeenJoker);
}

export function updateDebugView(App) {
    if (!App.game || !App.game.settings.debugMode) return;
    
    const debugContent = document.getElementById('debug-content');
    debugContent.innerHTML = ''; 

    if (App.game.wild_joker) {
        const jokerHeader = document.createElement('h4');
        jokerHeader.style.textAlign = 'center';
        jokerHeader.style.margin = '0 0 10px 0';
        jokerHeader.textContent = `Wild Joker for this Round: ${App.game.wild_joker.toString()}`;
        debugContent.appendChild(jokerHeader);
    }

    App.game.players.forEach((p, p_idx) => {
        if (p.isAi) {
            const playerDiv = document.createElement('div');
            playerDiv.className = 'debug-player';

            const createCardText = (card) => {
                if (!card) return '';
                const colorClass = (card.suit === 'Hearts' || card.suit === 'Diamonds') ? 'card-text-red' : 'card-text-black';
                return `<span class="${colorClass}" style="font-weight:bold;">${card.toString()}</span>`;
            };
            
            const analysis = App.game.getHandAnalysis(p);
            const realPoints = analysis.realPoints;
            
            const rankMap = new Map(p.ranks_order.map((r, i) => [r, i]));
            const suitMap = new Map(p.suits_order.map((s, i) => [s, i]));
            analysis.deadwood.sort((a, b) => (suitMap.get(a.suit) - suitMap.get(b.suit)) || (rankMap.get(a.rank) - rankMap.get(b.rank)));

            const meldsHtml = analysis.melds.map(meld => `[${meld.map(createCardText).join(' ')}]`).join(' ');
            const deadwoodHtml = analysis.deadwood.map(createCardText).join(' ');
            
            const potentialScore = App.game._evaluateHandPotential([...p.hand, ...p.melds.flat()], p);
            
            let fullHandHtml = meldsHtml;
            if (deadwoodHtml) {
                fullHandHtml += (meldsHtml ? ' | ' : '') + deadwoodHtml;
            }

            // --- NEW: Display the Last Move ---
            const drawnText = p.lastDrawnCard ? createCardText(p.lastDrawnCard) : '--';
            const discardedText = p.lastDiscardedCard ? createCardText(p.lastDiscardedCard) : '--';
            const moveHtml = `<span style="font-size: 12px; color: #333;">(Drawn: ${drawnText} | Discarded: ${discardedText})</span>`;
            
            const jokerSeenStatus = p.hasSeenJoker ? 'Yes' : 'No';
            playerDiv.innerHTML = `<b>${p.name} :</b> ${fullHandHtml} <br> ${moveHtml}(Joker Seen: ${jokerSeenStatus}) (Real Points: ${realPoints} | AI Score: ${Number(potentialScore).toFixed(1)})`;
            debugContent.appendChild(playerDiv);
        }
    });
}