import * as C from './config.js';

function drawCard(ctx, card, x, y, assets, width = C.CARD_WIDTH, height = C.CARD_HEIGHT) {
    if (!card) return;
    if (card.rank === 'JOKER') {
        if (assets.jokerImage.complete && assets.jokerImage.naturalHeight !== 0) {
            ctx.drawImage(assets.jokerImage, x, y, width, height);
        }
        return;
    }
    const suits = ['Hearts', 'Diamonds', 'Clubs', 'Spades'];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const sy = suits.indexOf(card.suit) * assets.cardOriginalHeight;
    const sx = ranks.indexOf(card.rank) * assets.cardOriginalWidth;

    if (sx === -1 || sy === -1 || !assets.cardOriginalWidth) {
        ctx.fillStyle = 'red';
        ctx.fillRect(x, y, width, height);
        return;
    }
    ctx.drawImage(assets.cardSpritesheet, sx, sy, assets.cardOriginalWidth, assets.cardOriginalHeight, x, y, width, height);
}

// --- UPDATED drawCardBack function ---
// It now draws the loaded PNG image instead of a solid color.
function drawCardBack(ctx, x, y, App, width = C.CARD_WIDTH, height = C.CARD_HEIGHT) {
    const { assets } = App;
    if (assets && assets.cardBackImage && assets.cardBackImage.complete && assets.cardBackImage.naturalHeight !== 0) {
        ctx.drawImage(assets.cardBackImage, x, y, width, height);
    } else {
        // Fallback to the solid color if the image isn't loaded
        ctx.fillStyle = '#27408B';
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = 'white';
        ctx.strokeRect(x, y, width, height);
    }
}

function drawUngroupButton(ctx, x, y) {
    ctx.fillStyle = '#D3D3D3';
    ctx.fillRect(x, y, C.UNGROUP_BTN_WIDTH, C.UNGROUP_BTN_HEIGHT);
    ctx.strokeStyle = 'black';
    ctx.strokeRect(x, y, C.UNGROUP_BTN_WIDTH, C.UNGROUP_BTN_HEIGHT);
    ctx.fillStyle = 'black';
    ctx.font = '24px Tahoma, Roboto, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⛓️‍💥', x + C.UNGROUP_BTN_WIDTH / 2, y + C.UNGROUP_BTN_HEIGHT / 2 + 2);
    ctx.textBaseline = 'alphabetic';
}

function drawStatusText(App) {
    const { ctx, game, humanPlayer, assets, jokerFlipState } = App;
    
    // --- Joker and Status Text Moved ---
    const statusX = 10;

    ctx.textAlign = 'left';
    ctx.fillStyle = 'white';
    ctx.font = '20px Tahoma, Roboto, "Segoe UI", sans-serif';
    ctx.fillText(`Wild Joker:`, statusX, 20);

    // --- Joker Reveal Animation Logic (Corrected) ---
    let jokerDrawnByFlip = false;
    if (jokerFlipState.animating) {
        jokerDrawnByFlip = true;
        const JOKER_X = statusX + 30; // Use the new statusX
        const JOKER_Y = 30;
        let flipSpeed = 15;
        if (jokerFlipState.phase === 1) {
            jokerFlipState.currentWidth -= flipSpeed;
            if (jokerFlipState.currentWidth <= 0) {
                jokerFlipState.currentWidth = 0;
                jokerFlipState.phase = 2;
                humanPlayer.hasSeenJoker = true;
            }
            const xOffset = (C.CARD_WIDTH - jokerFlipState.currentWidth) / 2;
            drawCardBack(ctx, JOKER_X + xOffset, JOKER_Y, App, jokerFlipState.currentWidth);
        } else {
            jokerFlipState.currentWidth += flipSpeed;
            if (jokerFlipState.currentWidth >= C.CARD_WIDTH) {
                jokerFlipState.currentWidth = C.CARD_WIDTH;
                jokerFlipState.animating = false;
            }
            const xOffset = (C.CARD_WIDTH - jokerFlipState.currentWidth) / 2;
            drawCard(ctx, game.wild_joker, JOKER_X + xOffset, JOKER_Y, assets, jokerFlipState.currentWidth);
        }
    }
    
    if (!jokerDrawnByFlip && game.wild_joker) {
        if (game.settings.hiddenJoker && !humanPlayer.hasSeenJoker) {
            drawCardBack(ctx, statusX + 30, 30, App);
        } else {
            drawCard(ctx, game.wild_joker, statusX + 30, 30, assets);
        }
    }

    const currentPlayer = game.players[game.current_player_index];
    let statusText;
    if (currentPlayer.isAi) {
        statusText = `${currentPlayer.name}'s Turn`;
    } else {
        statusText = App.pendingAiDeclaration ?
            `${game.players[App.pendingAiDeclaration.winnerIndex].name} declared! Arrange and Show` :
            `Your Turn: ${game.turn_state}`;
    }
    ctx.font = '16px Tahoma, Roboto, "Segoe UI", sans-serif';
    ctx.fillStyle = '#FFD700';
    ctx.fillText(statusText, statusX, 150);

    // Same rule as the real round-end scoring (jokers 0, no pure sequence => all cards count, cap 80)
    const totalPoints = game.computeHandPoints(humanPlayer);
    ctx.font = '16px Tahoma, Roboto, "Segoe UI", sans-serif';
    ctx.fillStyle = 'white';
    // Points, and the coins this hand would earn if someone else declared now (80 minus the points)
    ctx.fillText(`Points: ${totalPoints}`, statusX, 170);
    const pw = ctx.measureText(`Points: ${totalPoints}`).width;
    ctx.fillStyle = '#FFD700';
    ctx.fillText(` → 🪙 ${Math.max(0, 80 - totalPoints)}`, statusX + pw, 170);

    if (game.message.text) {
        // Banner between the piles and the hand, so it never hides the pile labels.
        ctx.font = 'bold 18px Tahoma, Roboto, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        const w = Math.min(520, ctx.measureText(game.message.text).width + 40);
        const cx = C.SCREEN_WIDTH / 2 + 60;
        ctx.fillStyle = 'rgba(255, 255, 153, 0.92)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(cx - w / 2, 146, w, 30, 8); else ctx.rect(cx - w / 2, 146, w, 30);
        ctx.fill();
        ctx.fillStyle = 'black';
        ctx.fillText(game.message.text, cx, 167);
    }
}

export function drawGame(App) {
    const { ctx, game, humanPlayer, assets } = App;
    ctx.clearRect(0, 0, C.SCREEN_WIDTH, C.SCREEN_HEIGHT);
    ctx.fillStyle = '#005000';
    ctx.fillRect(0, 0, C.SCREEN_WIDTH, C.SCREEN_HEIGHT);

    // --- Stock & Discard Piles MOVED to far left ---
    const stockPileRect = { x: 250, y: 40 };
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.font = '18px Tahoma, Roboto, "Segoe UI", sans-serif';
    ctx.fillText(`Stock (${game.stock_pile.length})`, stockPileRect.x + C.CARD_WIDTH / 2, stockPileRect.y - 15);
    if (game.stock_pile.length > 0) drawCardBack(ctx, stockPileRect.x, stockPileRect.y, App);

    const discardPileRect = { x: 350, y: 40 };
    ctx.fillText(`Discard (${game.discard_pile.length})`, discardPileRect.x + C.CARD_WIDTH / 2, discardPileRect.y - 15);
    if (game.discard_pile.length > 0) {
        const topCard = game.discard_pile[game.discard_pile.length - 1];
        if (!new Set(App.animatedCards.map(a => a.card)).has(topCard)) {
            drawCard(ctx, topCard, discardPileRect.x, discardPileRect.y, assets);
        }
    }

    // --- Opponent hands displayed HORIZONTALLY ---
    game.players.forEach((player, p_idx) => {
        if (player.isAi) {
            const aiPlayerIndex = p_idx - 1;
            const startX = 480 + (aiPlayerIndex * (C.CARD_WIDTH * 0.7 + 50));
            const startY = 40;
            ctx.fillStyle = 'white';
            ctx.textAlign = 'left';
            ctx.font = '14px Tahoma, Roboto, "Segoe UI", sans-serif';
            ctx.fillText(player.name, startX, startY - 10);
            // Always draw one representative card back for each opponent.
            drawCardBack(ctx, startX, startY, App, C.CARD_WIDTH * 0.7, C.CARD_HEIGHT * 0.7);
        }
    });

    // --- Player's Hand and Melds (no change) ---
    App.ungroupButtonRects.length = 0;
    const handAndMeldY = 200;
    let meldsTotalWidth = 0;
    if (humanPlayer.melds.length > 0) {
        humanPlayer.melds.forEach(meld => {
            meldsTotalWidth += (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP) + C.MELD_SPACING;
        });
    }
    const handTotalWidth = humanPlayer.hand.length * C.CARD_OVERLAP + (C.CARD_WIDTH - C.CARD_OVERLAP);
    const totalPlayAreaWidth = meldsTotalWidth + handTotalWidth;
    let playAreaStartX = (C.SCREEN_WIDTH - totalPlayAreaWidth) / 2;
    if (playAreaStartX < 0) playAreaStartX = C.CARD_MARGIN;

    let currentMeldX = playAreaStartX;
    humanPlayer.melds.forEach((meld, meldIndex) => {
        meld.forEach((card, cardIndex) => {
            if (App.drag && card === App.drag.card) return; // drawn under the finger
            drawCard(ctx, card, currentMeldX + cardIndex * C.CARD_OVERLAP, handAndMeldY, assets);
        });
        const meldWidth = (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP);
        const btnX = currentMeldX + (meldWidth / 2) - (C.UNGROUP_BTN_WIDTH / 2);
        const btnY = handAndMeldY - C.UNGROUP_BTN_HEIGHT - 5;
        drawUngroupButton(ctx, btnX, btnY);
        App.ungroupButtonRects.push({ x: btnX, y: btnY, width: C.UNGROUP_BTN_WIDTH, height: C.UNGROUP_BTN_HEIGHT, meldIndex });
        currentMeldX += meldWidth + C.MELD_SPACING;
    });

    const handStartX = playAreaStartX + meldsTotalWidth;
    const dragged = App.drag ? App.drag.card : null;
    humanPlayer.hand.forEach((card, index) => {
        if (card === dragged) return; // drawn under the finger below
        if (!new Set(App.animatedCards.map(a => a.card)).has(card)) {
            const isSelected = humanPlayer.selectedIndices.includes(index);
            drawCard(ctx, card, handStartX + index * C.CARD_OVERLAP, isSelected ? handAndMeldY - 20 : handAndMeldY, assets);
        }
    });

    drawStatusText(App);

    // Drag and drop: highlight where the card would go, then draw it under the finger.
    if (App.drag) {
        const t = App.drag.target;
        ctx.save();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#FFD700';
        ctx.setLineDash([8, 5]);
        if (t && t.type === 'discard') ctx.strokeRect(345, 35, C.CARD_WIDTH + 10, C.CARD_HEIGHT + 10);
        if (t && t.type === 'meld') {
            let x = playAreaStartX;
            humanPlayer.melds.forEach((meld, i) => {
                const w = meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP;
                if (i === t.meldIndex) ctx.strokeRect(x - 4, handAndMeldY - 4, w + 8, C.CARD_HEIGHT + 8);
                x += w + C.MELD_SPACING;
            });
        }
        if (t && t.type === 'hand') {
            const slot = Math.max(0, Math.min(humanPlayer.hand.length - 1, Math.round((App.drag.x - C.CARD_WIDTH / 2 - handStartX) / C.CARD_OVERLAP)));
            const gx = handStartX + slot * C.CARD_OVERLAP;
            ctx.setLineDash([]);
            ctx.beginPath(); ctx.moveTo(gx - 2, handAndMeldY - 6); ctx.lineTo(gx - 2, handAndMeldY + C.CARD_HEIGHT + 6); ctx.stroke();
        }
        ctx.restore();
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.5)';
        ctx.shadowBlur = 12;
        drawCard(ctx, App.drag.card, App.drag.x - C.CARD_WIDTH / 2, App.drag.y - C.CARD_HEIGHT / 2, assets);
        ctx.restore();
    }

    for (let i = App.animatedCards.length - 1; i >= 0; i--) {
        const anim = App.animatedCards[i];
        if (anim.showBack) {
            drawCardBack(ctx, anim.x, anim.y, App);
        } else {
            drawCard(ctx, anim.card, anim.x, anim.y, assets);
        }
        if (anim.update()) {
            if (anim.onComplete) anim.onComplete();
            App.animatedCards.splice(i, 1);
        }
    }
}