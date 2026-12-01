# Classic Indian Rummy - A Progressive Web App

This is a fully-featured, web-based Rummy card game built with HTML, CSS, and modern JavaScript. It was developed as a collaborative project to showcase advanced game logic, a smart AI opponent, and modern web features like Progressive Web App (PWA) capabilities for offline play.

## Features

- **Classic Indian Rummy Rules:** Plays with 1 human player against 1 to 3 AI opponents, using a multi-deck shoe of cards.
- **Smart AI Opponent:** The AI evaluates its hand to make strategic decisions, keeps track of discarded cards and opponent pickups, and will declare to win the round.
- **Progressive Web App (PWA):** The game can be "installed" on a desktop or mobile home screen for a native app-like experience.
- **Offline Capable:** Thanks to a service worker, the game caches all necessary assets and can be played anytime, anywhere, even without an internet connection.
- **Authentic Rules Implemented:**
  - Wild Joker & Printed Jokers.
  - Mandatory two sequences, including one pure sequence, for a valid declaration.
  - "Golden Rummy" (a set of three identical cards) is correctly treated as a pure sequence.
  - **Gold coins:** every deal is independent (no fixed number of rounds). The winner collects every other player's deadwood points as gold coins (max 80 each); nobody loses coins. Coins and records are saved on the device.
  - **Joker-free double:** a declaration made without using any joker doubles the coins collected (a wild-rank card used in its natural place still counts as joker-free).
  - **Wrong declaration:** every other player collects 80 coins.
  - **Titles** from Novice up to Rummy Raja (10,000 coins) and beyond, a leaderboard with wins, joker-free wins, best streak and biggest deal win, and a gold-coin animation after every deal.
- **Learner Mode:** An optional mode to see the AI's cards and its calculated potential points in real-time, perfect for learning the game's strategy.
- **Smooth Animations:** All player actions, such as dealing, drawing, and discarding, are represented by clean and logical animations.
- **Persistent Leaderboard:** Coins, wins, streaks and titles are saved on the device.
- **Android and Windows apps:** built automatically by GitHub Actions (Capacitor APK and Electron installer), alongside the PWA.

## Downloads

- **Android:** APK from the [Releases page](https://github.com/SRathinaGiri/IndianRummy/releases) (or the download page at https://srathinagiri.github.io/IndianRummy/).
- **Windows:** installer from the same Releases page.
- **Classic web version (legacy):** https://srathinagiri.github.io/IndianRummy/legacy/ - the original PWA (fixed rounds, lowest score wins), kept unchanged.

## Repository Layout

| Folder | What it is |
|---|---|
| `index.html`, `sw.js` | Download page served by GitHub Pages; `sw.js` retires the old PWA that used to live at this address |
| `app/` | The Gold Coin Edition game (HTML/JS), packaged into the apps |
| `android/` | Capacitor Android project (signed in CI with the shared keystore) |
| `desktop/` | Electron wrapper and Windows installer settings |
| `legacy/` | The original PWA, frozen |
| `scripts/` | `build-web.mjs` (copies `app/` into `www/`) and `test-logic.mjs` (`npm test`) |

Every push to `main` builds the APK and the Windows installer with GitHub Actions and publishes them as releases.

## How to Run Locally

1. `npm ci && npm test`
2. Play in a browser: run `python -m http.server` in the repo root and open `http://localhost:8000/app/`.
3. Windows app: `cd desktop && npm ci && npm start`.
4. Android: `npm run sync`, then open `android/` in Android Studio.

## How to Play

The objective is to be the first to arrange all 13 of your cards into valid sequences and sets. For a detailed guide on the rules we implemented, please see the `how-to-play.html` page.

### Basic Gameplay
1.  **Draw:** On your turn, draw a card from either the closed **Stock** pile or the open **Discard** pile.
2.  **Meld:** If you have valid sequences or sets, you can group them by selecting the cards and clicking the "Group" button.
3.  **Discard:** You must end your turn by discarding one card to the Discard pile.

---
*This game was built by S. Rathinagiri, working as a coding partner with Google Gemini and ChatGPT Codex.*
