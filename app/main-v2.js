import * as C from './config.js';
import * as Drawing from './drawing-v2.js';
import * as UI from './ui.js';
import { RummyGameLogic, Player } from './rummy-logic.js';
import * as Coins from './coins.js';
import { playCoinShower, celebrateTitle } from './coin-fx.js';
import { saveDeal, loadDeal, clearDeal } from './save-deal.js';

document.addEventListener('DOMContentLoaded', () => {
    const App = {
        // --- Game State & Core Properties ---
        game: null,
        humanPlayer: null,
        isAnimating: false,
        isDiscarding: false,
        animatedCards: [],
        ungroupButtonRects: [],
        pickedFromDiscardThisTurn: null,
        declarationResult: null,
        nextAction: null,
        messageTimer: null,
        jokerFlipState: { animating: false, phase: 1, currentWidth: 0 },
        fastMode: false,
        pendingAiDeclaration: null,
        ledger: null,          // persistent gold-coin ledger (coins.js)
        lastTitleUps: [],      // titles reached in the deal just finished
        coinFx: null,          // running coin animation (so it can be skipped)
        confirmOpen: false,    // declare confirmation showing
        lastSettings: null,
        autoStartRequested: false,
        pendingAutoStartSettings: null,
        hasArchivedCurrentGame: false,

        // --- DOM Elements & Context ---
        canvas: document.getElementById('gameCanvas'),
        ctx: null,
        Elements: {},

        // --- Asset Management ---
        assets: {
            cardSpritesheet: new Image(),
            jokerImage: new Image(),
            gameIcon: new Image(),
            cardBackImage: new Image(),
            cardOriginalWidth: 0,
            cardOriginalHeight: 0,
            sounds: {}
        },
        
        // --- Initialization ---
        init() {
            this.ctx = this.canvas.getContext('2d');
            this.fitCanvas();
            window.addEventListener('resize', () => this.fitCanvas());
            window.addEventListener('orientationchange', () => setTimeout(() => this.fitCanvas(), 200));
            this.loadAssets();
            this.Elements = UI.initializeUI(this);
            this.loadPersistedSettings();
            this.updateHomePurse();
            this.setupPointerInput();
            let resumed = false;
            try {
                resumed = this.resumeSavedDeal();
            } catch (e) {
                // A saved deal that cannot be restored must never lock the game: drop it and start clean.
                console.error('Could not restore the saved deal', e);
                clearDeal();
                this.game = null;
                document.body.classList.remove('in-game');
                this.Elements.gameContainer.style.display = 'none';
                this.Elements.settingsScreen.style.display = 'block';
                resumed = false;
            }
            if (!resumed) this.maybeTriggerAutoStart();
            // Save the deal whenever the app is hidden or closed.
            document.addEventListener('visibilitychange', () => { if (document.hidden) this.persistDeal(); });
            window.addEventListener('pagehide', () => this.persistDeal());

            // Service worker registration handled in index.html
        },

        // Scale the 800x310 table to the screen, and draw it at the screen's real pixel density
        // so card text stays sharp on phones.
        fitCanvas() {
            const dpr = Math.min(window.devicePixelRatio || 1, 3);
            this.canvas.width = Math.round(C.SCREEN_WIDTH * dpr);
            this.canvas.height = Math.round(C.SCREEN_HEIGHT * dpr);
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            this.ctx.imageSmoothingQuality = 'high';
            const controls = document.querySelector('.controls');
            const controlsH = controls ? controls.offsetHeight + 16 : 70;
            const learner = this.game && this.game.settings.debugMode ? 0.35 : 0; // leave room for Learner Mode
            const availW = window.innerWidth - 12;
            const availH = (window.innerHeight - controlsH - 24) * (1 - learner);
            const scale = Math.max(0.3, Math.min(availW / C.SCREEN_WIDTH, availH / C.SCREEN_HEIGHT, 1.6));
            this.canvas.style.width = `${Math.floor(C.SCREEN_WIDTH * scale)}px`;
            this.canvas.style.height = `${Math.floor(C.SCREEN_HEIGHT * scale)}px`;
            this.Elements && this.Elements.gameContainer && (this.Elements.gameContainer.style.width = this.canvas.style.width);
        },

        toTable(event) {
            const r = this.canvas.getBoundingClientRect();
            return {
                x: (event.clientX - r.left) * (C.SCREEN_WIDTH / r.width),
                y: (event.clientY - r.top) * (C.SCREEN_HEIGHT / r.height)
            };
        },

        // Where each of the human's hand cards and melds is drawn.
        handGeometry() {
            const { playAreaStartX, handStartX, handY } = this.getHandLayout(0);
            const meldRects = [];
            let x = playAreaStartX;
            this.humanPlayer.melds.forEach((meld, i) => {
                const w = meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP;
                meldRects.push({ x, y: handY, width: w, height: C.CARD_HEIGHT, meldIndex: i });
                x += w + C.MELD_SPACING;
            });
            return { handStartX, handY, meldRects };
        },

        handIndexAt(p) {
            const { handStartX, handY } = this.handGeometry();
            const hand = this.humanPlayer.hand;
            for (let i = hand.length - 1; i >= 0; i--) {
                const x = handStartX + i * C.CARD_OVERLAP;
                const y = this.humanPlayer.selectedIndices.includes(i) ? handY - 20 : handY;
                const w = i === hand.length - 1 ? C.CARD_WIDTH : C.CARD_OVERLAP;
                if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + C.CARD_HEIGHT) return i;
            }
            return -1;
        },

        // A card inside one of the human's groups: { meldIndex, card }, or null.
        meldCardAt(p) {
            const { meldRects } = this.handGeometry();
            for (const r of meldRects) {
                if (p.x < r.x || p.x > r.x + r.width || p.y < r.y || p.y > r.y + r.height) continue;
                const meld = this.humanPlayer.melds[r.meldIndex];
                const i = Math.max(0, Math.min(meld.length - 1, Math.floor((p.x - r.x) / C.CARD_OVERLAP)));
                return { meldIndex: r.meldIndex, card: meld[i] };
            }
            return null;
        },

        // Touch and mouse: a tap works as before; pressing a card and moving it drags it.
        // Drop on another place in the hand to reorder, on a group to add it, or on the discard pile to throw it.
        setupPointerInput() {
            const DRAG_START = 8; // table units
            this.drag = null;
            let press = null;
            this.canvas.addEventListener('pointerdown', (e) => {
                if (!this.game || !this.humanPlayer || this.isAnimating || this.game.turn_state === 'ROUND_OVER') { press = { tapOnly: true, e }; return; }
                const p = this.toTable(e);
                const index = this.handIndexAt(p);
                const inMeld = index < 0 ? this.meldCardAt(p) : null;
                press = { p, index, inMeld, e, tapOnly: index < 0 && !inMeld };
                if (!press.tapOnly) this.canvas.setPointerCapture(e.pointerId);
            });
            this.canvas.addEventListener('pointermove', (e) => {
                if (!press || press.tapOnly) return;
                const p = this.toTable(e);
                if (!this.drag && Math.hypot(p.x - press.p.x, p.y - press.p.y) > DRAG_START) {
                    const card = press.inMeld ? press.inMeld.card : this.humanPlayer.hand[press.index];
                    this.drag = { card, fromMeld: !!press.inMeld, x: p.x, y: p.y, target: null };
                }
                if (this.drag) {
                    this.drag.x = p.x; this.drag.y = p.y;
                    this.drag.target = this.dropTarget(p);
                    e.preventDefault();
                }
            });
            const finish = (e, cancelled) => {
                const wasDrag = this.drag;
                this.drag = null;
                if (!press) return;
                const start = press;
                press = null;
                if (wasDrag) { if (!cancelled) this.dropCard(wasDrag, this.toTable(e)); return; }
                if (!cancelled) this.handleCanvasClick(start.e);
            };
            this.canvas.addEventListener('pointerup', (e) => finish(e, false));
            this.canvas.addEventListener('pointercancel', (e) => finish(e, true));
        },

        canActNow() {
            const g = this.game;
            return g && !this.isAnimating && !g.players[g.current_player_index].isAi && g.turn_state === 'ACTION';
        },

        dropTarget(p) {
            const inRect = (r) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
            const discardRect = { x: 340, y: 30, width: C.CARD_WIDTH + 20, height: C.CARD_HEIGHT + 20 };
            if (inRect(discardRect)) return { type: 'discard' };
            const { meldRects } = this.handGeometry();
            const meld = meldRects.find(inRect);
            if (meld) return { type: 'meld', meldIndex: meld.meldIndex };
            if (p.y > 150) return { type: 'hand' };
            return null;
        },

        dropCard(drag, p) {
            const player = this.humanPlayer;
            const target = this.dropTarget(p);
            if (!target) return;
            if (drag.fromMeld) {
                const mi = player.melds.findIndex(m => m.includes(drag.card));
                if (mi < 0) return;
                if (target.type === 'meld' && target.meldIndex === mi) return; // dropped back on its own group
                if (target.type === 'discard' && !(this.canActNow() && !this.pendingAiDeclaration)) {
                    this.setMessage('Wait for your turn to discard.', 2000);
                    return;
                }
                // Lift the card out of its group; a group left with fewer than three cards goes back to the hand.
                const meld = player.melds[mi];
                meld.splice(meld.indexOf(drag.card), 1);
                if (meld.length < 3) {
                    player.hand.push(...meld);
                    player.melds.splice(mi, 1);
                    if (target.type === 'meld' && target.meldIndex > mi) target.meldIndex--;
                }
                player.hand.push(drag.card);
                player.selectedIndices = [];
            }
            const from = player.hand.indexOf(drag.card);
            if (from < 0) return;
            if (target.type === 'discard') {
                const total = player.hand.length + player.melds.flat().length;
                if (this.canActNow() && !this.pendingAiDeclaration && total === 14) {
                    player.selectedIndices = [from];
                    this.handleDiscard(true); // a drag is its own confirmation: no need to select first
                } else {
                    this.setMessage(total === 14 ? 'Wait for your turn to discard.' : 'Draw a card first.', 2000);
                }
                return;
            }
            if (target.type === 'meld') {
                if (!(this.canActNow() || this.pendingAiDeclaration)) return;
                const meld = player.melds[target.meldIndex];
                player.hand.splice(from, 1);
                meld.push(drag.card);
                const rankMap = new Map(player.ranks_order.map((r, i) => [r, i]));
                meld.sort((a, b) => rankMap.get(a.rank) - rankMap.get(b.rank));
                player.selectedIndices = [];
                this.playSound('meld');
                return;
            }
            // Reorder within the hand
            const { handStartX } = this.handGeometry();
            let to = Math.round((p.x - C.CARD_WIDTH / 2 - handStartX) / C.CARD_OVERLAP);
            to = Math.max(0, Math.min(player.hand.length - 1, to));
            player.hand.splice(from, 1);
            player.hand.splice(to, 0, drag.card);
            player.selectedIndices = [];
        },

        // "Auto" button: arrange the hand into groups the way the computer would.
        handleAutoArrange() {
            if (!this.game || !this.humanPlayer || this.isAnimating || this.game.turn_state === 'ROUND_OVER') return;
            this.playSound('click');
            this.game.autoMeld(this.humanPlayer);
            this.humanPlayer.selectedIndices = [];
            const n = this.humanPlayer.melds.length;
            this.setMessage(n ? `Arranged into ${n} group${n > 1 ? 's' : ''}.` : 'No groups found yet.', 1800);
        },

        // AI Assist: show the player's arrangement next to the AI's, with points, and let them choose.
        openAssist() {
            if (!this.game || !this.humanPlayer || this.isAnimating || this.game.turn_state === 'ROUND_OVER' || this.assistOpen) return;
            this.playSound('click');
            const player = this.humanPlayer;
            const forbidden = this.pickedFromDiscardThisTurn ? player.hand.concat(player.melds.flat())
                .find(c => c.rank === this.pickedFromDiscardThisTurn.rank && c.suit === this.pickedFromDiscardThisTurn.suit) : null;
            const myDraw = this.game.current_player_index === 0 && this.game.turn_state === 'DRAW' && !this.pendingAiDeclaration;
            const advice = this.game.adviseHand(player, forbidden, myDraw);
            this.assistAdvice = advice;
            const g = this.game;
            const cardHtml = (c, extra = '') => {
                const red = c.suit === 'Hearts' || c.suit === 'Diamonds';
                const wild = g.isJoker(c, player) && c.rank !== 'JOKER';
                return `<span class="mc${red ? ' red' : ''}${wild ? ' wild' : ''}${extra}">${c.toString()}</span>`;
            };
            const render = (arr, throwCard) => {
                const groups = arr.melds.map(m => `<span class="assist-group${g.isPureSequence(m, player) ? ' pure' : ''}">${m.map(c => cardHtml(c)).join('')}</span>`);
                const loose = arr.hand.filter(c => c !== throwCard);
                if (loose.length) groups.push(`<span class="assist-group loose">${loose.map(c => cardHtml(c)).join('')}</span>`);
                if (throwCard) groups.push(`<span>throw ➜ ${cardHtml(throwCard, ' throw')}</span>`);
                return groups.join('');
            };
            document.getElementById('assist-mine').innerHTML = render(advice.mine, null);
            document.getElementById('assist-ai').innerHTML = render(advice.ai, advice.discard);
            document.getElementById('assist-mine-points').textContent = `${advice.mine.points} points`;
            document.getElementById('assist-ai-points').textContent = advice.declare ? 'ready to declare!'
                : advice.after !== null ? `${advice.ai.points} points now, ${advice.after} after the throw` : `${advice.ai.points} points`;
            const gain = advice.mine.points - advice.ai.points;
            let note;
            if (advice.declare) note = `🎉 You can declare: throw ${advice.discard.toString()} and press Declare.`;
            else if (gain > 0) note = `The AI's grouping leaves ${gain} fewer points.`;
            else note = 'Your grouping is already as good as the AI\'s.';
            if (!advice.declare && advice.discard) note += ` The AI would throw ${advice.discard.toString()}.`;
            if (this.pendingAiDeclaration) note += ' Arrange your cards to cut the points you hand over.';
            // Your turn to draw: would the AI take the open card?
            if (advice.draw) {
                const d = advice.draw, top = d.top.toString();
                let line;
                if (!d.take) line = `Draw: the AI would leave ${top} and take from the closed pile.`;
                else if (d.declare) line = `Draw: the AI would take ${top}, then throw ${d.throwCard.toString()} and declare!`;
                else if (d.throwCard) line = `Draw: the AI would take ${top}, then throw ${d.throwCard.toString()} (points ${advice.ai.points} → ${d.after}).`;
                else line = `Draw: the AI would take ${top}.`;
                note = `🃏 ${line} ${note}`;
            }
            document.getElementById('assist-note').textContent = note;
            document.getElementById('assist-panel').style.display = 'flex';
            this.assistOpen = true;
        },

        closeAssist(useAi) {
            document.getElementById('assist-panel').style.display = 'none';
            this.assistOpen = false;
            const advice = this.assistAdvice;
            this.assistAdvice = null;
            if (!useAi || !advice || !this.game || this.game.turn_state === 'ROUND_OVER') return;
            const player = this.humanPlayer;
            // Only apply if the cards have not changed since the panel opened.
            const now = [...player.melds.flat(), ...player.hand];
            if (now.length !== advice.cards.length || now.some(c => !advice.cards.includes(c))) return;
            this.playSound('meld');
            player.melds = advice.ai.melds.map(m => [...m]);
            player.hand = advice.ai.hand.filter(c => c !== advice.discard);
            if (advice.discard) player.hand.push(advice.discard);
            player.selectedIndices = advice.discard ? [player.hand.length - 1] : [];
            this.setMessage(advice.declare ? 'Ready: press Declare.' : advice.discard ? 'The AI\'s throw is selected: Discard it, or pick another card.' : 'Arranged the AI\'s way.', 2500);
        },

        loadAssets() {
            this.assets.cardSpritesheet.src = 'cards.png';
            this.assets.jokerImage.src = 'joker.png';
            this.assets.gameIcon.src = 'icon-512x512.png';
            this.assets.cardBackImage.src = 'card-back.png';
            this.assets.cardSpritesheet.onload = () => {
                this.assets.cardOriginalWidth = this.assets.cardSpritesheet.width / 13;
                this.assets.cardOriginalHeight = this.assets.cardSpritesheet.height / 4;
            };
            const soundIds = ['shuffle', 'draw', 'discard', 'meld', 'declare', 'win', 'error', 'click'];
            soundIds.forEach(id => {
                this.assets.sounds[id] = document.getElementById(`audio-${id}`);
            });
        },

        normalizeSettings(raw = {}) {
            const safe = raw || {};
            const clampNumber = (value, fallback, min, max) => {
                const parsed = parseInt(value, 10);
                if (Number.isFinite(parsed)) {
                    if (typeof min === 'number') {
                        const lower = Math.max(parsed, min);
                        return typeof max === 'number' ? Math.min(lower, max) : lower;
                    }
                    return typeof max === 'number' ? Math.min(parsed, max) : parsed;
                }
                return fallback;
            };
            return {
                numPlayers: clampNumber(safe.numPlayers, 1, 1, 3),
                aiDifficulty: ['easy', 'medium', 'hard', 'master'].includes(safe.aiDifficulty) ? safe.aiDifficulty : 'hard',
                hiddenJoker: safe.hiddenJoker !== undefined ? !!safe.hiddenJoker : true,
                debugMode: !!safe.debugMode,
                fastMode: safe.fastMode !== undefined ? !!safe.fastMode : true
            };
        },

        getSettingsFromDom() {
            return this.normalizeSettings({
                numPlayers: document.getElementById('num-players').value,
                aiDifficulty: document.getElementById('ai-difficulty').value,
                hiddenJoker: document.getElementById('hidden-joker').checked,
                debugMode: document.getElementById('debug-mode').checked,
                fastMode: document.getElementById('fast-mode').checked
            });
        },

        applySettingsToDom(settings) {
            if (!settings) return;
            const normalized = this.normalizeSettings(settings);
            const numPlayersSelect = document.getElementById('num-players');
            const aiDifficultySelect = document.getElementById('ai-difficulty');
            if (numPlayersSelect) numPlayersSelect.value = String(normalized.numPlayers);
            if (aiDifficultySelect) aiDifficultySelect.value = normalized.aiDifficulty;
            const hiddenJokerCheckbox = document.getElementById('hidden-joker');
            const debugModeCheckbox = document.getElementById('debug-mode');
            const fastModeCheckbox = document.getElementById('fast-mode');
            if (hiddenJokerCheckbox) hiddenJokerCheckbox.checked = !!normalized.hiddenJoker;
            if (debugModeCheckbox) debugModeCheckbox.checked = !!normalized.debugMode;
            if (fastModeCheckbox) fastModeCheckbox.checked = !!normalized.fastMode;
        },

        loadPersistedSettings() {
            let storedSettings = null;
            const raw = localStorage.getItem('rummyLastSettings');
            if (raw) {
                try {
                    storedSettings = this.normalizeSettings(JSON.parse(raw));
                } catch (e) {
                    console.error('Failed to parse saved settings', e);
                }
            }
            if (!storedSettings) {
                storedSettings = this.getSettingsFromDom();
            } else {
                this.applySettingsToDom(storedSettings);
            }
            this.lastSettings = storedSettings;
        },

        maybeTriggerAutoStart() {
            const autoStart = localStorage.getItem('rummyAutoStart');
            if (autoStart === 'true') {
                localStorage.removeItem('rummyAutoStart');
                this.requestAutoStart(this.lastSettings);
            }
        },

        requestAutoStart(settings) {
            this.autoStartRequested = true;
            this.pendingAutoStartSettings = this.normalizeSettings(settings || this.lastSettings || this.getSettingsFromDom());
            const attemptStart = () => {
                if (!this.autoStartRequested) return;
                if (this.assets.cardSpritesheet.complete && this.assets.cardSpritesheet.naturalHeight !== 0) {
                    this.autoStartRequested = false;
                    const pending = this.pendingAutoStartSettings;
                    this.pendingAutoStartSettings = null;
                    this.startGame(pending);
                } else {
                    setTimeout(attemptStart, 150);
                }
            };
            attemptStart();
        },

        playSound(name) {
            if (this.fastMode) return;
            const sound = this.assets.sounds[name];
            if (sound) {
                sound.currentTime = 0;
                sound.play().catch(e => console.error(`Audio Error`, e));
            }
        },

        // --- Deal in progress: saved so that closing the app cannot be used to get a fresh hand ---
        // `extra` lets a caller save the state a moment ahead of an animation (cards already in hands).
        persistDeal(extra = null) {
            const g = this.game;
            if (!g || g.turn_state === 'ROUND_OVER' || !this.humanPlayer) return;
            const undo = [];
            if (extra && extra.hands) {
                extra.hands.forEach((cards, i) => { const p = g.players[i]; undo.push([p, p.hand]); p.hand = [...p.hand, ...cards]; });
            }
            const prevState = g.turn_state;
            if (extra && extra.turnState) g.turn_state = extra.turnState;
            else if (this.isAnimating && !extra) { if (undo.length) undo.forEach(([p, h]) => { p.hand = h; }); return; }
            saveDeal({
                game: g,
                controller: {
                    pickedFromDiscardThisTurn: this.pickedFromDiscardThisTurn || null,
                    pendingAiDeclaration: this.pendingAiDeclaration || null,
                    settings: this.lastSettings || null
                }
            });
            g.turn_state = prevState;
            undo.forEach(([p, h]) => { p.hand = h; });
        },

        // Called at start-up: if a deal was in progress, go straight back into it.
        resumeSavedDeal() {
            const saved = loadDeal();
            if (!saved) return false;
            const settings = this.normalizeSettings(saved.controller.settings || saved.game.settings);
            this.applySettingsToDom(settings);
            this.lastSettings = { ...settings };
            this.fastMode = settings.fastMode;
            this.resetStateForNewGame();
            this.game = saved.game;
            this.humanPlayer = this.game.players[0];
            this.pickedFromDiscardThisTurn = saved.controller.pickedFromDiscardThisTurn || null;
            this.pendingAiDeclaration = saved.controller.pendingAiDeclaration || null;
            this.hasArchivedCurrentGame = false;
            this.Elements.settingsScreen.style.display = 'none';
            this.Elements.scoreboardScreen.style.display = 'none';
            this.Elements.showdownScreen.style.display = 'none';
            this.Elements.gameContainer.style.display = 'block';
            this.Elements.debugArea.style.display = this.game.settings.debugMode ? 'block' : 'none';
            document.body.classList.add('in-game');
            this.fitCanvas();
            this.syncScoresFromLedger();
            this.gameLoop();
            if (this.pendingAiDeclaration) {
                this.setMessage(`Welcome back. ${this.pendingAiDeclaration.winnerName} has declared: arrange your cards and press Show.`, 4000);
            } else if (this.game.players[this.game.current_player_index].isAi) {
                this.setMessage('Welcome back: continuing your deal.', 2000);
                this.checkAiTurn();
            } else {
                this.setMessage(`Welcome back: continuing your deal. Your turn to ${this.game.turn_state === 'DRAW' ? 'draw' : 'discard'}.`, 3500);
            }
            return true;
        },

        // --- Gold-coin ledger ---
        syncScoresFromLedger() {
            this.ledger = Coins.loadLedger();
            this.game.scores = this.game.players.map(p => Coins.getRecord(this.ledger, p.name).coins);
        },

        // Called once per finished deal, right after game.endRound().
        recordFinishedDeal() {
            const result = this.game.lastRoundResult;
            if (!result) return;
            this.ledger = Coins.loadLedger();
            const names = this.game.players.map(p => p.name);
            const coinsBefore = names.map(n => Coins.getRecord(this.ledger, n).coins);
            const { titleUps } = Coins.recordDeal(this.ledger, names, result);
            Coins.saveLedger(this.ledger);
            clearDeal();
            this.coinsBeforeDeal = coinsBefore;
            this.game.scores = names.map(n => this.ledger.players[n].coins);
            this.lastTitleUps = titleUps;
        },

        updateHomePurse() {
            const el = document.getElementById('home-purse');
            if (!el) return;
            const rec = Coins.getRecord(Coins.loadLedger(), 'You');
            const title = Coins.titleFor(rec.coins);
            const next = Coins.nextTitle(rec.coins);
            el.innerHTML = `<div class="purse-coins">🪙 ${Coins.formatCoins(rec.coins)}</div>
                <div class="purse-title">${title.icon} ${title.name}</div>
                ${next ? `<div class="purse-next">${Coins.formatCoins(next.min - rec.coins)} coins to ${next.icon} ${next.name}</div>` : ''}`;
        },

        // --- Game Loop ---
        gameLoop() {
            if (!this.game) return;
            const now = performance.now();
            if (!this.isAnimating && now - (this.lastDealSave || 0) > 400) {
                this.lastDealSave = now;
                this.persistDeal();
            }
            Drawing.drawGame(this);
            UI.updateButtons(this);
            UI.updateDebugView(this);
            if (this.animatedCards.length === 0 && this.isAnimating) {
                this.isAnimating = false;
                if (this.nextAction) {
                    this.nextAction();
                    this.nextAction = null;
                }
            }
            requestAnimationFrame(() => this.gameLoop());
        },

        // --- Main Game Flow & Actions ---
        
        startGame(customSettings = null) {
            this.autoStartRequested = false;
            this.pendingAutoStartSettings = null;

            const settings = this.normalizeSettings(customSettings || this.getSettingsFromDom());
            this.applySettingsToDom(settings);
            this.lastSettings = { ...settings };
            localStorage.setItem('rummyLastSettings', JSON.stringify(this.lastSettings));

            this.fastMode = settings.fastMode;
            this.playSound('shuffle');

            this.resetStateForNewGame();

            this.Elements.settingsScreen.style.display = 'none';
            this.Elements.scoreboardScreen.style.display = 'none';
            this.Elements.showdownScreen.style.display = 'none';
            this.Elements.gameContainer.style.display = 'block';
            this.Elements.debugArea.style.display = settings.debugMode ? 'block' : 'none';
            document.body.classList.add('in-game');

            this.pendingAiDeclaration = null;
            this.hasArchivedCurrentGame = false;

            const playerNames = ['You'];
            for (let i = 0; i < settings.numPlayers; i++) {
                playerNames.push(Coins.COMPUTER_NAMES[i]);
            }

            this.game = new RummyGameLogic(playerNames, settings);
            this.humanPlayer = this.game.players[0];
            this.fitCanvas();
            this.syncScoresFromLedger();

            this.gameLoop();
            this.animateInitialDeal();
        },

        resetStateForNewGame() {
            if (this.messageTimer) {
                clearTimeout(this.messageTimer);
                this.messageTimer = null;
            }
            if (this.coinFx) { this.coinFx.skip(); this.coinFx = null; }
            this.game = null;
            this.humanPlayer = null;
            this.isAnimating = false;
            this.isDiscarding = false;
            this.animatedCards = [];
            this.ungroupButtonRects = [];
            this.pickedFromDiscardThisTurn = null;
            this.declarationResult = null;
            this.nextAction = null;
            this.pendingAiDeclaration = null;
            this.jokerFlipState = { animating: false, phase: 1, currentWidth: 0 };
        },

        async animateInitialDeal() {
            this.isAnimating = true;
            this.setMessage('Dealing cards...');
            const stockPilePos = { x: 250, y: 40 }; // New coordinate
            const dealtCards = Array.from({ length: this.game.players.length }, () => []);
            for (let i = 0; i < 13; i++) {
                for (let p_idx = 0; p_idx < this.game.players.length; p_idx++) {
                    const card = this.game.deck.deal();
                    if (card) dealtCards[p_idx].push(card);
                }
            }
            this.persistDeal({ hands: dealtCards, turnState: 'DRAW' });

            if (this.fastMode) {
                for (let p_idx = 0; p_idx < this.game.players.length; p_idx++) {
                    this.game.players[p_idx].addCards(dealtCards[p_idx]);
                }
                this.humanPlayer.sortHand();
                this.isAnimating = false;
                this.game.turn_state = 'DRAW';
                this.announceFirstTurn();
                this.checkAiTurn();
                return;
            }
            const animationPromises = [];
            for (let i = 0; i < 13; i++) {
                for (let p_idx = 0; p_idx < this.game.players.length; p_idx++) {
                    const promise = new Promise(resolve => {
                        setTimeout(() => {
                            const card = dealtCards[p_idx][i];
                            if (!card) {
                                resolve();
                                return;
                            }
                            this.playSound('draw');
                            let endPos;
                            let showBack = true;
                            if (p_idx === 0) {
                                const handAndMeldY = 200;
                                const finalHandWidth = 13 * C.CARD_OVERLAP + (C.CARD_WIDTH - C.CARD_OVERLAP);
                                const handStartX = (C.SCREEN_WIDTH - finalHandWidth) / 2;
                                endPos = { x: handStartX + i * C.CARD_OVERLAP, y: handAndMeldY };
                                showBack = false;
                            } else {
                                const aiPlayerIndex = p_idx - 1;
                                const startX = 480 + (aiPlayerIndex * (C.CARD_WIDTH * 0.7 + 50));
                                const startY = 40;
                                endPos = { x: startX, y: startY };
                            }
                            this.animateCard(card, stockPilePos, endPos, resolve, showBack, 0.12);
                        }, (i * this.game.players.length + p_idx) * 50);
                    });
                    animationPromises.push(promise);
                }
            }
            await Promise.all(animationPromises);
            for (let p_idx = 0; p_idx < this.game.players.length; p_idx++) {
                this.game.players[p_idx].addCards(dealtCards[p_idx]);
            }
            this.humanPlayer.sortHand();
            this.isAnimating = false;
            this.game.turn_state = 'DRAW';
            this.announceFirstTurn();
            this.checkAiTurn();
        },

        announceFirstTurn() {
            const first = this.game.players[this.game.current_player_index];
            if (!first.isAi) this.setMessage('Your turn to draw.', 3000);
            else this.setMessage(`${first.name} plays first this round.`, 1500);
        },

        // Where the human's hand currently starts on the canvas (melds are laid out first).
        getHandLayout(extraHandCards = 0) {
            const player = this.humanPlayer;
            let meldsTotalWidth = 0;
            player.melds.forEach(meld => {
                meldsTotalWidth += (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP) + C.MELD_SPACING;
            });
            const handCount = player.hand.length + extraHandCards;
            const handTotalWidth = handCount * C.CARD_OVERLAP + (C.CARD_WIDTH - C.CARD_OVERLAP);
            let playAreaStartX = (C.SCREEN_WIDTH - (meldsTotalWidth + handTotalWidth)) / 2;
            if (playAreaStartX < 0) playAreaStartX = C.CARD_MARGIN;
            return { playAreaStartX, handStartX: playAreaStartX + meldsTotalWidth, handY: 200 };
        },

        async checkAiTurn() {
            if (this.isAnimating || !this.game || this.game.turn_state === 'ROUND_OVER') return;
            this.pickedFromDiscardThisTurn = null; 
            let currentPlayer = this.game.players[this.game.current_player_index];
            if (currentPlayer.isAi && this.game.turn_state === 'DRAW') {
                this.setMessage(`${currentPlayer.name} is thinking...`);
                await this.sleep(1200);
                const turnResult = this.game.executeAiTurn();

                if (turnResult.declared) {
                    this.playSound('declare');

                    if (this.game.settings.hiddenJoker && !this.humanPlayer.hasSeenJoker) {
                        this.jokerFlipState.animating = true;
                        this.humanPlayer.canRevealJoker = true;
                        this.humanPlayer.hasSeenJoker = true;
                        await this.sleep(1000); // Wait for the animation to finish
                    }

                    this.setMessage(`${currentPlayer.name} has declared! Arrange your cards and press Show.`);
                    await this.sleep(1000);
                    this.pendingAiDeclaration = {
                        winnerIndex: this.game.current_player_index,
                        discarded: turnResult.discarded,
                        winnerName: currentPlayer.name
                    };
                    this.game.current_player_index = 0;
                    this.game.turn_state = 'ACTION';
                    return;
                }
                
                if (turnResult && turnResult.drawn) {
                    this.playSound('draw');
                    this.setMessage(`${currentPlayer.name} drew a card.`);
                    
                    const stockPilePos = { x: 250, y: 40 };
                    const discardPilePos = { x: 350, y: 40 };
                    const aiPlayerIndex = this.game.current_player_index - 1;
                    const aiHandArea = {
                        x: 480 + (aiPlayerIndex * (C.CARD_WIDTH * 0.7 + 50)),
                        y: 40
                    };
                    const drawStartPos = turnResult.source === 'discard' ? discardPilePos : stockPilePos;

                    this.animateCard(turnResult.drawn, drawStartPos, aiHandArea, async () => {
                         await this.sleep(1000);
                         if (turnResult.discarded) {
                            this.playSound('discard');
                            this.setMessage(`${currentPlayer.name} discarded ${turnResult.discarded.toString()}`);
                            this.isDiscarding = true;
                            this.animateCard(turnResult.discarded, aiHandArea, discardPilePos, () => {
                                this.game.playerDiscardCard(turnResult.discarded);
                                this.game.nextTurn();
                                this.isDiscarding = false;
                                this.nextAction = () => this.checkAiTurn(); 
                            });
                         } else {
                            this.game.nextTurn();
                            this.nextAction = () => this.checkAiTurn();
                         }
                    }, true);
                } else {
                    this.game.nextTurn();
                    this.checkAiTurn();
                }
            }
        },

        handleSort() { this.playSound('click'); this.humanPlayer.sortHand(); },


        handleMeld() {
            if (this.Elements.meldButton.disabled || this.isAnimating) return;
            
            const player = this.humanPlayer;
            const handAndMeldY = 200;

            let meldsTotalWidth = 0;
            if (player.melds.length > 0) {
                player.melds.forEach(meld => {
                    meldsTotalWidth += (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP) + C.MELD_SPACING;
                });
            }
            const handTotalWidth = player.hand.length * C.CARD_OVERLAP + (C.CARD_WIDTH - C.CARD_OVERLAP);
            const totalPlayAreaWidth = meldsTotalWidth + handTotalWidth;
            let playAreaStartX = (C.SCREEN_WIDTH - totalPlayAreaWidth) / 2;
            if (playAreaStartX < 0) playAreaStartX = C.CARD_MARGIN;
            const handStartX = playAreaStartX + meldsTotalWidth;

            let cardsToAnimate = [];
            player.selectedIndices.forEach(index => {
                cardsToAnimate.push({
                    card: player.hand[index],
                    startPos: { 
                        x: handStartX + index * C.CARD_OVERLAP,
                        y: handAndMeldY - 20
                    }
                });
            });
            
            const newMeldX = playAreaStartX + meldsTotalWidth;
            
            const cardsToMeld = player.selectedIndices.map(i => player.hand[i]);
            
            const sortedIndices = player.selectedIndices.sort((a,b) => b-a);
            sortedIndices.forEach(index => player.hand.splice(index, 1));
            player.selectedIndices = [];
            
            this.playSound('meld');

            let animatedCount = cardsToAnimate.length;
            const onSingleCardAnimationComplete = () => {
                animatedCount--;
                if (animatedCount === 0) {
                    player.melds.push(cardsToMeld);
                    
                    // After melding, check if the HUMAN player has now earned the right to see the joker.
                    if (this.game.settings.hiddenJoker && !player.canRevealJoker) {
                        if (player.melds.some(meld => this.game.isPureSequence(meld, player))) {
                            player.canRevealJoker = true;
                        }
                    }
                }
            };
            
            cardsToAnimate.forEach((item, index) => {
                const targetPos = {
                    x: newMeldX + index * C.CARD_OVERLAP,
                    y: handAndMeldY
                }
                this.animateCard(item.card, item.startPos, targetPos, onSingleCardAnimationComplete);
            });
        },
        
        handleDiscard(fromDrag = false) {
            if ((!fromDrag && this.Elements.discardButton.disabled) || this.isAnimating) return;
            const player = this.humanPlayer;
            const selectedCardIndex = player.selectedIndices[0];
            const cardToDiscard = player.hand[selectedCardIndex];

            if (this.pickedFromDiscardThisTurn && cardToDiscard.rank === this.pickedFromDiscardThisTurn.rank && cardToDiscard.suit === this.pickedFromDiscardThisTurn.suit) {
                this.setMessage("You cannot discard the card you just picked.", 3000);
                return;
            }
            this.playSound('discard');
            const handAndMeldY = 200;

            let meldsTotalWidth = 0;
            if (player.melds.length > 0) {
                player.melds.forEach(meld => {
                    meldsTotalWidth += (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP) + C.MELD_SPACING;
                });
            }
            const handTotalWidth = player.hand.length * C.CARD_OVERLAP + (C.CARD_WIDTH - C.CARD_OVERLAP);
            const totalPlayAreaWidth = meldsTotalWidth + handTotalWidth;
            let playAreaStartX = (C.SCREEN_WIDTH - totalPlayAreaWidth) / 2;
            if (playAreaStartX < 0) playAreaStartX = C.CARD_MARGIN;
            const handStartX = playAreaStartX + meldsTotalWidth;
            
            const startPos = {x: handStartX + selectedCardIndex * C.CARD_OVERLAP, y: handAndMeldY - 20 };
            const endPos = { x: 350, y: 40 }; // discard pile position

            player.hand.splice(selectedCardIndex, 1);
            player.selectedIndices = [];
            this.isDiscarding = true;
            this.animateCard(cardToDiscard, startPos, endPos, () => {
                this.game.playerDiscardCard(cardToDiscard);
                this.game.nextTurn();
                this.isDiscarding = false;
                this.nextAction = () => this.checkAiTurn();
            });
        },

        // Declare button: needs exactly one selected card (the one thrown), then an in-game confirmation
        // so nobody declares by accident. It never tells the player whether the declaration is valid.
        handleDeclare() {
            if (this.pendingAiDeclaration) {
                this.finalizeAiDeclaration();
                return;
            }
            if (this.confirmOpen || this.isAnimating) return;
            const player = this.humanPlayer;
            if (player.selectedIndices.length !== 1) {
                this.playSound('error');
                this.setMessage(player.selectedIndices.length === 0
                    ? 'Tap the card you want to throw first, then Declare.'
                    : 'Select only the one card you want to throw.', 3000);
                return;
            }
            const card = player.hand[player.selectedIndices[0]];
            const loose = player.hand.length - 1;
            const groups = player.melds.length + (loose > 0 ? 1 : 0);
            const red = card.suit === 'Hearts' || card.suit === 'Diamonds';
            const box = document.getElementById('confirm-declare');
            document.getElementById('confirm-declare-text').innerHTML =
                `Declare now and throw <b class="${red ? 'card-text-red' : 'card-text-black'} confirm-card">${card.toString()}</b>?<br>` +
                `<small>Your cards will be checked as ${groups} group${groups === 1 ? '' : 's'}` +
                (loose > 0 && player.melds.length ? ` (the ${loose} cards not yet grouped count as one group)` : '') +
                `. If the declaration is wrong, you earn no coins this deal and count 80 points.</small>`;
            box.style.display = 'flex';
            this.confirmOpen = true;
        },

        closeDeclareConfirm(confirmed) {
            document.getElementById('confirm-declare').style.display = 'none';
            this.confirmOpen = false;
            if (confirmed && this.game && this.game.turn_state === 'ACTION' && this.humanPlayer.selectedIndices.length === 1) this.performDeclare();
        },

        performDeclare() {
            this.playSound('declare');
            const player = this.game.players[this.game.current_player_index];
            const selectedCardIndex = player.selectedIndices[0];
            const finalDiscard = player.hand[selectedCardIndex];

            // --- THIS IS THE FIX ---
            // Create a temporary "dummy" player to safely test the declaration.
            const dummyPlayer = new Player('dummy', false);
            dummyPlayer.hasSeenJoker = player.hasSeenJoker;
            // The dummy player's melds start with the real player's melds.
            dummyPlayer.melds = player.melds.map(meld => [...meld]); 
            // The rest of the hand is treated as one final meld.
            const handCardsAsMeld = player.hand.filter((c, i) => i !== selectedCardIndex);
            if (handCardsAsMeld.length > 0) {
                dummyPlayer.melds.push(handCardsAsMeld);
            }
            
            // Validate the dummy player's complete hand.
            const result = this.game.validateDeclaration(dummyPlayer);
            
            if (result.isValid) {
                // If valid, apply the changes to the real player.
                player.hand.splice(selectedCardIndex, 1);
                if (player.hand.length > 0) {
                    player.melds.push(player.hand.splice(0, player.hand.length));
                }
                this.game.playerDiscardCard(finalDiscard);
                const winnerIndex = this.game.current_player_index;
                this.game.players.forEach((p, i) => {
                    if (i !== winnerIndex) this.game.autoMeld(p);
                });
                this.game.endRound(winnerIndex, null);
                this.recordFinishedDeal();
                this.declarationResult = { isValid: true, winnerName: player.name, penaltyPlayer: null };
                this.displayShowdownScreen();
            } else {
                // If invalid, it's a wrong declaration.
                this.game.endRound(null, this.game.current_player_index);
                this.recordFinishedDeal();
                this.declarationResult = { isValid: false, winnerName: null, penaltyPlayer: player };
                this.displayShowdownScreen();
            }
        },

        finalizeAiDeclaration() {
            const { winnerIndex, discarded, winnerName } = this.pendingAiDeclaration;
            if (discarded) {
                this.game.playerDiscardCard(discarded);
            }
            this.game.endRound(winnerIndex, null);
            this.recordFinishedDeal();
            this.declarationResult = { isValid: true, winnerName, penaltyPlayer: null };
            this.pendingAiDeclaration = null;
            this.Elements.declareButton.textContent = 'Declare';
            this.displayShowdownScreen();
        },
        
        drawCardAndAnimate(card, startPos, showBack) {
            if (!card) return;
            this.playSound('draw');
            
            const { handStartX, handY } = this.getHandLayout(1);
            const endPos = { x: handStartX + this.humanPlayer.hand.length * C.CARD_OVERLAP, y: handY };

            this.animateCard(card, startPos, endPos, () => {
                this.humanPlayer.addCards([card]);
                this.game.turn_state = 'ACTION';
                this.setMessage("Select cards to meld, or one to discard.", 4000);
            }, showBack);
        },


        handleCanvasClick(event) {
            if (!this.game || this.game.turn_state === 'ROUND_OVER' || this.isAnimating || this.game.players[this.game.current_player_index].isAi) {
                return;
            }

            const canvasRect = this.canvas.getBoundingClientRect();
            const mouse = {
                x: (event.clientX - canvasRect.left) * (C.SCREEN_WIDTH / canvasRect.width),
                y: (event.clientY - canvasRect.top) * (C.SCREEN_HEIGHT / canvasRect.height)
            };
            
            if (this.game.turn_state === 'DRAW') {
                const stockPileRect = { x: 250, y: 40, width: C.CARD_WIDTH, height: C.CARD_HEIGHT };
                const discardPileRect = { x: 350, y: 40, width: C.CARD_WIDTH, height: C.CARD_HEIGHT };

                if (mouse.x >= stockPileRect.x && mouse.x <= stockPileRect.x + stockPileRect.width && mouse.y >= stockPileRect.y && mouse.y <= stockPileRect.y + stockPileRect.height) {
                    const reshuffled = this.game.stock_pile.length === 0;
                    const card = this.game.takeFromStock();
                    if (!card) {
                        this.setMessage('No cards left in stock. Pick from the discard pile.', 3000);
                        return;
                    }
                    if (reshuffled) this.playSound('shuffle');
                    this.persistDeal({ hands: [[card]], turnState: 'ACTION' });
                    this.drawCardAndAnimate(card, stockPileRect, true);
                } else if (mouse.x >= discardPileRect.x && mouse.x <= discardPileRect.x + discardPileRect.width && mouse.y >= discardPileRect.y && mouse.y <= discardPileRect.y + discardPileRect.height) {
                    const card = this.game.takeFromDiscard();
                    if (!card) return;
                    this.pickedFromDiscardThisTurn = card;
                    this.persistDeal({ hands: [[card]], turnState: 'ACTION' });
                    this.drawCardAndAnimate(card, discardPileRect, false);
                }
            } else if (this.game.turn_state === 'ACTION') {
                // The rest of this function remains unchanged.
                const handAndMeldY = 200;

                for (let i = 0; i < this.ungroupButtonRects.length; i++) {
                    const rect = this.ungroupButtonRects[i];
                    if (mouse.x >= rect.x && mouse.x <= rect.x + rect.width && mouse.y >= rect.y && mouse.y <= rect.y + rect.height) {
                        this.playSound('click');
                        this.game.ungroupMeld(rect.meldIndex);
                        return;
                    }
                }
                
                let meldsTotalWidth = 0;
                if (this.humanPlayer.melds.length > 0) {
                    this.humanPlayer.melds.forEach(meld => {
                        meldsTotalWidth += (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP) + C.MELD_SPACING;
                    });
                }
                const handTotalWidth = this.humanPlayer.hand.length * C.CARD_OVERLAP + (C.CARD_WIDTH - C.CARD_OVERLAP);
                const totalPlayAreaWidth = meldsTotalWidth + handTotalWidth;
                let playAreaStartX = (C.SCREEN_WIDTH - totalPlayAreaWidth) / 2;
                if (playAreaStartX < 0) playAreaStartX = C.CARD_MARGIN;

                if (this.humanPlayer.selectedIndices.length === 1) {
                    if (mouse.y >= handAndMeldY && mouse.y <= handAndMeldY + C.CARD_HEIGHT) {
                        let currentMeldX = playAreaStartX;
                        for (let i = 0; i < this.humanPlayer.melds.length; i++) {
                            const meld = this.humanPlayer.melds[i];
                            const meldWidth = (meld.length * C.CARD_OVERLAP + C.CARD_WIDTH - C.CARD_OVERLAP);
                            if (mouse.x >= currentMeldX && mouse.x <= currentMeldX + meldWidth) {
                                const cardIndexToMove = this.humanPlayer.selectedIndices[0];
                                const cardToMove = this.humanPlayer.hand[cardIndexToMove];
                                if (cardToMove) {
                                    this.playSound('meld');
                                    this.humanPlayer.hand.splice(cardIndexToMove, 1);
                                    meld.push(cardToMove);
                                    const rankMap = new Map(this.humanPlayer.ranks_order.map((r, i) => [r, i]));
                                    meld.sort((a, b) => rankMap.get(a.rank) - rankMap.get(b.rank));
                                    this.humanPlayer.selectedIndices = [];
                                    return;
                                }
                            }
                            currentMeldX += meldWidth + C.MELD_SPACING;
                        }
                    }
                }

                if (mouse.y >= handAndMeldY - 20 && mouse.y <= handAndMeldY + C.CARD_HEIGHT) {
                    const handStartX = playAreaStartX + meldsTotalWidth;
                    for (let i = this.humanPlayer.hand.length - 1; i >= 0; i--) {
                        const cardX = handStartX + i * C.CARD_OVERLAP;
                        const isSelected = this.humanPlayer.selectedIndices.includes(i);
                        const currentCardY = isSelected ? handAndMeldY - 20 : handAndMeldY;
                        const clickableWidth = (i === this.humanPlayer.hand.length - 1) ? C.CARD_WIDTH : C.CARD_OVERLAP;
                        if (mouse.x >= cardX && mouse.x <= cardX + clickableWidth && mouse.y >= currentCardY && mouse.y <= currentCardY + C.CARD_HEIGHT) {
                            this.humanPlayer.toggleSelection(i);
                            return;
                        }
                    }
                }
            }
        },
        
        sleep(ms) { return new Promise(resolve => setTimeout(resolve, this.fastMode ? 0 : ms)); },

        setMessage(text, duration = 2000) {
            if (!this.game) return;
            this.game.message.text = text;
            if (this.messageTimer) clearTimeout(this.messageTimer);
            this.messageTimer = setTimeout(() => {
                if (this.game) this.game.message.text = '';
            }, duration);
        },

        animateCard(card, startPos, endPos, onComplete, showBack = false, speed = 0.15) {
            if (this.fastMode) {
                this.isAnimating = true;
                const finalize = () => {
                    this.isAnimating = false;
                    if (this.nextAction) {
                        const action = this.nextAction;
                        this.nextAction = null;
                        action();
                    }
                };

                const result = onComplete ? onComplete() : null;
                if (result && typeof result.then === 'function') {
                    result.then(finalize);
                } else {
                    finalize();
                }
                return;
            }
            const animation = {
                card, x: startPos.x, y: startPos.y, targetX: endPos.x, targetY: endPos.y, showBack, speed,
                update: function() {
                    const dx = this.targetX - this.x;
                    const dy = this.targetY - this.y;
                    const dist = Math.sqrt(dx*dx + dy*dy);
                    if (dist < 15) { this.x = this.targetX; this.y = this.targetY; return true; }
                    this.x += dx * this.speed;
                    this.y += dy * this.speed;
                    return false;
                },
                onComplete
            };
            this.animatedCards.push(animation);
            this.isAnimating = true;
        },

        displayShowdownScreen() {
            document.body.classList.remove('in-game');
            this.drag = null;
            this.Elements.gameContainer.style.display = 'none';
            this.Elements.debugArea.style.display = 'none';
            this.Elements.showdownScreen.style.display = 'block';
            const { winnerName, penaltyPlayer } = this.declarationResult;
            const showdownTitle = document.getElementById('showdown-title');
            const showdownContent = document.getElementById('showdown-content');
            const result = this.game.lastRoundResult;
            if (this.declarationResult.isValid) {
                this.playSound('win');
                showdownTitle.textContent = winnerName === 'You' ? 'You Win the Deal!' : `${winnerName} Wins the Deal!`;
                if (result && result.jokerFree) showdownTitle.textContent += ' 🌟 Joker-free: coins doubled!';
                if (result && result.goldenRummy) showdownTitle.textContent += ' 🥇 Golden Rummy!';
            } else {
                this.playSound('error');
                showdownTitle.textContent = `${penaltyPlayer.name} Made a Wrong Declaration! No coins for them this deal.`;
            }

            // Coin strip: one chip per player; coins fly between chips.
            const strip = document.getElementById('coin-strip');
            strip.innerHTML = '';
            const before = this.coinsBeforeDeal || this.game.scores;
            this.game.players.forEach((player, index) => {
                const chip = document.createElement('div');
                chip.className = 'coin-chip';
                chip.dataset.index = index;
                const title = Coins.titleFor(before[index]);
                chip.innerHTML = `<div class="chip-name">${player.name}</div>
                    <div class="chip-title">${title.icon} ${title.name}</div>
                    <div class="chip-coins">🪙 <span class="chip-count">${Coins.formatCoins(before[index])}</span></div>
                    <div class="chip-gain"></div>`;
                strip.appendChild(chip);
            });

            showdownContent.innerHTML = '';
            this.game.players.forEach((player, index) => {
                let pointsLine = '';
                if (result) {
                    const pts = result.points ? result.points[index] : 0;
                    const coins = Coins.formatCoins(result.delta[index]);
                    if (result.penaltyPlayerIndex === index) pointsLine = 'Wrong declaration: counted as 80 points, no coins this deal';
                    else if (result.winnerIndex === index && result.penaltyPlayerIndex === null) {
                        pointsLine = result.multiplier > 1
                            ? `Winner: 🪙 (80 + 20 bonus) × 2 joker-free = ${coins}`
                            : `Winner: 🪙 80 + 20 bonus = ${coins}`;
                    } else pointsLine = `${pts} point${pts === 1 ? '' : 's'}: 🪙 80 − ${pts} = ${coins}`;
                }
                const playerArea = document.createElement('div');
                playerArea.className = 'showdown-player-area';
                const createTextForCards = (cards) => cards.map(card => `<span class="${(card.suit === 'Hearts' || card.suit === 'Diamonds') ? 'card-text-red' : 'card-text-black'}">${card.toString()}</span>`).join(' ');
                const meldsHtml = player.melds.map(meld => `<span>[${createTextForCards(meld)}]</span>`).join(' ');
                const handHtml = createTextForCards(player.hand);
                playerArea.innerHTML = `<h4>${player.name}</h4><p>${pointsLine}</p><p>Melds:</p><div class="showdown-card-list">${meldsHtml || 'None'}</div><p>Hand (Deadwood):</p><div class="showdown-card-list">${handHtml || 'None'}</div>`;
                showdownContent.appendChild(playerArea);
            });

            // Every player's coins fly in from the table (the middle).
            const transfers = [];
            if (result) {
                this.game.players.forEach((_, i) => {
                    if (result.delta[i] > 0) transfers.push({ from: 'pot', to: i, amount: result.delta[i] });
                });
            }
            if (this.coinFx) this.coinFx.skip();
            this.coinFx = playCoinShower({
                strip,
                transfers,
                startTotals: before,
                multiplier: result ? result.multiplier : 1,
                winnerIndex: result ? result.winnerIndex : null,
                fast: this.fastMode,
                muted: this.fastMode,
                format: Coins.formatCoins
            });
            // A new title is celebrated here, once the coins have landed (the Statistics screen only names it).
            this.titlesCelebrated = false;
            const ups = this.lastTitleUps || [];
            if (ups.length) {
                const fx = this.coinFx;
                fx.done.then(() => {
                    if (this.coinFx !== fx || this.Elements.showdownScreen.style.display === 'none') return;
                    this.titlesCelebrated = true;
                    ups.forEach(t => celebrateTitle(this.Elements.showdownScreen, t, !this.fastMode));
                });
            }
        },

        // Leave the showdown straight away: stop the coin animation and hide the screen.
        closeShowdown() {
            this.playSound('click');
            if (this.coinFx) { this.coinFx.skip(); this.coinFx = null; }
            this.Elements.showdownScreen.style.display = 'none';
            this.Elements.showdownScreen.querySelectorAll('.title-celebration').forEach(o => o.remove());
        },

        handleShowdownNextDeal() {
            this.closeShowdown();
            this.handleNextRound();
        },

        handleShowdownHome() {
            this.closeShowdown();
            this.handleScoreboardHome();
        },

        handleNextRound() {
            this.playSound('click');
            this.Elements.scoreboardScreen.style.display = 'none';

            this.pendingAiDeclaration = null;
            this.jokerFlipState = { animating: false, phase: 1, currentWidth: 0 };

            this.playSound('shuffle');
            this.Elements.gameContainer.style.display = 'block';
            this.Elements.debugArea.style.display = this.game.settings.debugMode ? 'block' : 'none';
            document.body.classList.add('in-game');
            this.fitCanvas();
            this.game.startNextRound();
            this.syncScoresFromLedger();
            this.animateInitialDeal();
        },

        handleScoreboardHome() {
            this.playSound('click');
            this.Elements.scoreboardScreen.style.display = 'none';
            this.resetStateForNewGame();
            this.Elements.gameContainer.style.display = 'none';
            this.Elements.debugArea.style.display = 'none';
            this.Elements.showdownScreen.style.display = 'none';
            this.Elements.settingsScreen.style.display = 'block';
            document.body.classList.remove('in-game');
            this.applySettingsToDom(this.lastSettings || this.getSettingsFromDom());
            this.updateHomePurse();
        },

        handleContinueToScoreboard() {
            this.closeShowdown();
            this.displayScoreboard();
        },

        displayScoreboard() {
            const scoreTable = document.getElementById('score-table');
            const roundWinnerText = document.getElementById('round-winner-text');
            const gameWinnerText = document.getElementById('game-winner-text');
            this.Elements.scoreboardScreen.style.display = 'block';

            const result = this.game.lastRoundResult;
            const dealNo = this.game.currentRound;
            if (result && result.penaltyPlayerIndex !== null) {
                roundWinnerText.textContent = `Deal ${dealNo}: ${this.game.players[result.penaltyPlayerIndex].name} made a wrong declaration`;
            } else if (result && result.winnerIndex !== null) {
                const w = this.game.players[result.winnerIndex].name;
                roundWinnerText.textContent = `Deal ${dealNo}: ${w} won 🪙 ${Coins.formatCoins(result.delta[result.winnerIndex])}${result.jokerFree ? ' (joker-free ×2)' : ''}${result.goldenRummy ? ' with a 🥇 Golden Rummy' : ''}`;
            } else {
                roundWinnerText.textContent = `Deal ${dealNo}`;
            }

            // Title announcements
            gameWinnerText.textContent = '';
            if (this.lastTitleUps && this.lastTitleUps.length) {
                gameWinnerText.textContent = this.lastTitleUps
                    .map(t => `${t.name === 'You' ? 'You are' : t.name + ' is'} now ${t.to.icon} ${t.to.name}!`).join('  ');
                if (!this.titlesCelebrated) this.lastTitleUps.forEach(t => celebrateTitle(this.Elements.scoreboardScreen, t, !this.fastMode));
                this.titlesCelebrated = true;
            }

            // Leaderboard of the players at this table, richest first
            this.ledger = Coins.loadLedger();
            const rows = this.game.players.map(p => ({ name: p.name, rec: Coins.getRecord(this.ledger, p.name) }))
                .sort((a, b) => b.rec.coins - a.rec.coins);
            scoreTable.innerHTML = `<thead><tr>
                <th>#</th><th>Player</th><th>Title</th><th>🪙 Coins</th><th>Last Deal</th>
                <th>Avg Points</th><th>Wins</th><th>Joker-free Wins</th><th>Golden Rummy</th><th>Best Streak</th><th>Biggest Deal Win</th>
            </tr></thead>`;
            const tbody = document.createElement('tbody');
            rows.forEach(({ name, rec }, rank) => {
                const title = Coins.titleFor(rec.coins);
                const row = tbody.insertRow();
                if (name === 'You') row.className = 'you-row';
                const cells = [
                    rank === 0 ? '🥇' : rank === 1 ? '🥈' : rank === 2 ? '🥉' : String(rank + 1),
                    name,
                    `${title.icon} ${title.name}`,
                    Coins.formatCoins(rec.coins),
                    rec.lastDeal > 0 ? `+${Coins.formatCoins(rec.lastDeal)}` : '0',
                    Coins.averagePoints(rec),
                    `${rec.wins} / ${rec.deals}`,
                    rec.jokerFreeWins,
                    rec.goldenRummies,
                    rec.currentStreak > 1 ? `${rec.bestStreak} (now ${rec.currentStreak}🔥)` : rec.bestStreak,
                    Coins.formatCoins(rec.biggestWin)
                ];
                cells.forEach(text => { row.insertCell().textContent = text; });
            });
            scoreTable.appendChild(tbody);
            document.getElementById('next-round-btn').textContent = 'Next Deal';
        },

        handleRevealJoker() {
            this.playSound('click');
            this.jokerFlipState.animating = true;
        }
    };
    
    App.init();
});
