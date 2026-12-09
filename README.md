# Indian Rummy - Gold Coin Edition

Classic 13-card Indian Rummy for one player against up to three computer opponents (Arjun, Meena and Karthik), with a self-trained AI. It runs fully offline as an Android app, a Windows app and in the browser. No sign-up, no ads, no data collected.

## Features

- **Classic Indian Rummy rules**
  - 1 to 3 computer opponents, played with three decks and printed jokers, plus a wild joker for every deal.
  - A valid declaration needs two sequences, one of them pure.
  - The optional **hidden-joker rule** reveals the wild joker only after your first pure sequence.
  - **Golden Rummy** (three identical cards) counts as a pure sequence, and the wins made with one are tracked as a rare statistic.
- **Gold coins: every player earns from their own hand**, and nobody ever loses coins. Each deal stands alone; there is no fixed number of rounds.
  - **Winner:** 80 + 20 bonus = **100 coins**. A **joker-free** declaration doubles it to **200** (a wild-rank card used in its natural place still counts as joker-free).
  - **Everyone else:** **80 minus their own card points** (J, Q, K and A count 10, number cards their face value, jokers 0, at most 80). 8 points earns 72 coins; 80 points earns none.
  - **Wrong declaration:** the declarer earns nothing and is counted as 80 points; everyone else earns 80 minus their points.
  - Your coins depend only on your own cards, so a tidy hand pays even when someone else wins.
  - During play the table shows **Points: 27 → 🪙 53**: your points now, and the coins you would earn if someone declared at that moment.
- **Statistics**
  - **Avg Points** per deal (a win counts as 0, lower is better) is the clearest single measure of skill.
  - Wins, joker-free wins, Golden Rummies, streaks, biggest deal win, and titles from Novice to Rummy Raja (10,000 coins) and up to Legend of the Table.
  - Each deal ends with a gold-coin animation.
- **A self-trained computer opponent**
  - Four levels: Easy, Medium, Hard and **Master**.
  - Master's play was tuned on tens of thousands of simulated deals, with a small neural network trained by evolution on top. See [`training/README.md`](training/README.md).
  - The computer players see only what a human player could see.
- **Made for phones**
  - Drag cards to arrange them, drag a card onto the discard pile to throw it, and confirm before declaring.
  - **Assist** shows your grouping next to the AI's, with the points for each and the card the AI would throw. You choose whether to use it.
  - The deal-end screen offers Next Deal, Statistics and Home without scrolling.
  - **Every deal is played to the end:** if you close the app mid-deal, it reopens at the same point with the same cards.
- **Learner Mode** shows the computer players' cards while you play, for learning.
- **Privacy:** everything stays on your device. See the [privacy policy](https://srathinagiri.github.io/IndianRummy/privacy.html).

## Downloads

- **Android:** [Google Play](https://play.google.com/store/apps/details?id=com.srathinagiri.rummy) (recommended, automatic updates), or the `.apk` from the [latest release](https://github.com/SRathinaGiri/IndianRummy/releases), or the download page at https://srathinagiri.github.io/IndianRummy/. Later versions install over it and keep your coins.
- **Windows:** the installer from the same Releases page.
- **Classic web version (legacy):** https://srathinagiri.github.io/IndianRummy/legacy/ is the original PWA (fixed rounds, lowest score wins), kept unchanged.

## Repository Layout

| Folder | What it is |
|---|---|
| `index.html`, `sw.js`, `privacy.html` | Download page and privacy policy served by GitHub Pages; `sw.js` retires the old PWA that used to live at this address |
| `app/` | The Gold Coin Edition game (HTML/JS), packaged into the apps |
| `android/` | Capacitor Android project (signed in CI with the shared keystore) |
| `desktop/` | Electron wrapper and Windows installer settings |
| `training/` | The AI training kit (tuning, neuroevolution and evaluation on simulated deals) |
| `store/` | Google Play listing kit: listing text, graphics and screenshots |
| `legacy/` | The original PWA, frozen |
| `scripts/` | `build-web.mjs` (copies every file in `app/` into `www/` and checks the imports) and `test-logic.mjs` (`npm test`) |

Every push to `main` runs the tests, builds the Android APK and app bundle (`.aab` for Google Play) and the Windows installer with GitHub Actions, and publishes them as releases.

## How to Run Locally

1. `npm ci && npm test`
2. Play in a browser: run `python -m http.server` in the repo root and open `http://localhost:8000/app/`.
3. Windows app: `npm run build:web`, then `cd desktop && npm ci && npm start`.
4. Android: `npm run sync`, then open `android/` in Android Studio.

## How to Play

The objective is to be the first to arrange all 13 of your cards into valid sequences and sets. The full rules are in the game's **How to Play** page (`app/how-to-play.html`).

1. **Draw:** on your turn, take a card from the closed **stock** or the open **discard pile**.
2. **Arrange:** drag cards into order, select cards and press **Group** to make a sequence or set, or use **Assist**.
3. **Discard:** end your turn by throwing one card, either by dragging it onto the discard pile or with **Discard**.
4. **Declare:** when your 13 cards form two sequences (one pure) plus any sets, press **Declare** and throw your 14th card.

---
*This game was built by S. Rathinagiri, working as a coding partner with Google Gemini and ChatGPT Codex.*
