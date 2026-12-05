# Google Play listing kit — Indian Rummy

Everything needed to fill in the Play Console for `com.srathinagiri.rummy`.

## Upload

| Item | Where |
|---|---|
| App bundle | `IndianRummy-v<version>-build<code>.aab` from the latest [GitHub release](https://github.com/SRathinaGiri/IndianRummy/releases/latest). Signed with the upload key (alias `srgcalendar`), so enrol in **Play App Signing** and let Google hold the app-signing key. |
| versionCode | `100 + GitHub Actions run number`. It always increases, so every new build can be uploaded over the last. |
| App icon (512×512, 32-bit PNG) | `icon-512x512.png` |
| Feature graphic (1024×500) | `feature-graphic-1024x500.png` |
| Phone screenshots (1792×1008, 16:9) | `screenshots/01-table.png` … `06-home.png`, in that order. Upload the same set for 7-inch and 10-inch tablets. |
| Privacy policy URL | https://srathinagiri.github.io/IndianRummy/privacy.html |

## Store listing

**App name** (30 characters max)

```
Indian Rummy - Gold Coins
```

**Short description** (80 characters max)

```
13-card Indian Rummy against smart offline AI. Collect gold coins, earn titles.
```

**Full description**

```
Classic 13-card Indian Rummy, played against three computer opponents — Arjun, Meena and Karthik — right on your phone. No sign-up, no internet, no ads.

HOW IT PLAYS
• Three decks with printed jokers, plus a wild joker for every deal.
• Form a pure sequence, a second sequence and sets, then declare.
• Drag cards to arrange them, or tap Assist to compare your grouping with the AI's.
• Hidden-joker rule available: the wild joker is revealed only after your first pure sequence.

GOLD COINS AND TITLES
• Every player earns coins from their own hand: the winner 100, everyone else 80 minus their points.
• Track your average points per deal, the truest measure of skill.
• Win without using any joker and your coins are doubled.
• Watch the coins fly to the winner after every deal.
• Rise from Novice to Rummy Raja, Rummy Maharaja and beyond, up to Legend of the Table.
• Track wins, joker-free wins, streaks, biggest win and the rare Golden Rummy.

A SELF-TRAINED AI
Choose Easy, Medium, Hard or Master. The Master opponent learned its play from tens of thousands of simulated deals, and it only sees what a human player could see.

PLAY FAIR, PLAY FOR FUN
Gold coins are points only. They cannot be bought, sold, won as money or exchanged for anything. There are no in-app purchases and no real-money play.

Your coins and statistics stay on your device. The game collects no personal data.
```

**Category:** Game › Card  **Tags:** Card, Casual, Offline (pick from Play's list)
**Contact e-mail:** your developer e-mail (required by Play; shown publicly)
**Website:** https://srathinagiri.github.io/IndianRummy/

## App content answers

| Section | Answer |
|---|---|
| Privacy policy | URL above |
| Ads | No, the app contains no ads |
| App access | All functionality is available without special access |
| Content rating (IARC) | Category: Game. Answer every question honestly; the one that matters is **simulated gambling**: the game is a card game scored with virtual points that have no money value. If the questionnaire's definition covers that, answer Yes. Expect a teen-level rating (for example PEGI 12 / ESRB Teen) rather than Everyone. |
| Target audience | **18 and over** (or 13+ at the lowest). Do not select any age group under 13: Families policy does not allow apps with real or simulated gambling. |
| News app | No |
| Data safety | Does the app collect or share user data? **No.** (Data is stored only on the device and never leaves it, which Play does not count as collection.) No encryption-in-transit question arises because nothing is sent. |
| Government app | No |
| Financial features | None |
| Health | None |
| Real-money gambling, games and contests | Not applicable: no real money, no purchases, no prizes |

## Before each release

1. Bump `APP_VERSION` in `app/config.js`, push to `main`, wait for the Android build.
2. Download the `.aab` from the release and upload it to a track (internal testing first).
3. If screens changed, regenerate screenshots with `scripts/store-screenshots.py`.
