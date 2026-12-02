# Play Store screenshots (1792x1008, 16:9 landscape). Needs Playwright.
# Serve a COPY of app/ on port 8790 in which main-v2.js has "window.__App = App;" added
# before "App.init();" (used to set up the demo hands); output goes to /tmp/shots/.
import asyncio, json
from playwright.async_api import async_playwright

URL = 'http://localhost:8790'
OUT = '/tmp/shots/'
SETTINGS = {'numPlayers': 3, 'aiDifficulty': 'master', 'hiddenJoker': False, 'debugMode': False, 'fastMode': False}
LEDGER = {'version': 3, 'totalDeals': 142, 'goldenRummies': 1, 'recent': [], 'players': {
    'You':     {'coins': 11840, 'deals': 142, 'wins': 41, 'jokerFreeWins': 6, 'goldenRummies': 1, 'currentStreak': 2, 'bestStreak': 5, 'biggestWin': 412},
    'Arjun':   {'coins': 9615, 'deals': 142, 'wins': 36, 'jokerFreeWins': 3, 'goldenRummies': 0, 'currentStreak': 0, 'bestStreak': 4, 'biggestWin': 360},
    'Meena':   {'coins': 8960, 'deals': 142, 'wins': 34, 'jokerFreeWins': 4, 'goldenRummies': 0, 'currentStreak': 0, 'bestStreak': 3, 'biggestWin': 388},
    'Karthik': {'coins': 9320, 'deals': 142, 'wins': 31, 'jokerFreeWins': 2, 'goldenRummies': 0, 'currentStreak': 0, 'bestStreak': 4, 'biggestWin': 330}}}

MID = """() => {
  const A = window.__App, me = A.humanPlayer, C = me.hand[0].constructor, c = (r, s) => new C(s, r);
  me.melds = [[c('5','Hearts'), c('6','Hearts'), c('7','Hearts'), c('8','Hearts')], [c('9','Spades'), c('9','Diamonds'), c('9','Clubs')]];
  me.hand = [c('Q','Clubs'), c('K','Clubs'), c('3','Diamonds'), c('4','Diamonds'), c('6','Diamonds'), c('J','Spades'), c('2','Spades')];
  me.selectedIndices = [];
}"""

RIG = """() => {
  const A = window.__App, g = A.game, me = A.humanPlayer;
  const C = me.hand[0].constructor;
  const c = (r, s) => new C(s, r);
  me.melds = [
    [c('5','Hearts'), c('6','Hearts'), c('7','Hearts')],
    [c('9','Clubs'), c('10','Clubs'), c('J','Clubs'), c('Q','Clubs')],
    [c('7','Spades'), c('7','Diamonds'), c('7','Clubs')],
    [c('K','Hearts'), c('K','Spades'), c('K','Diamonds')]];
  me.hand = [c('2','Clubs')];
  me.selectedIndices = [0];
  A.performDeclare();
}"""


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); errs = []
        ctx = await b.new_context(viewport={'width': 896, 'height': 504}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL + '/index.html')
        await pg.evaluate(f"localStorage.clear(); localStorage.setItem('rummyLastSettings', {json.dumps(json.dumps(SETTINGS))}); localStorage.setItem('rummyCoinLedger', {json.dumps(json.dumps(LEDGER))})")
        await pg.reload(); await pg.wait_for_timeout(600)
        await pg.screenshot(path=OUT + '1-home.png')
        await pg.click('#start-game-btn'); await pg.wait_for_timeout(2500)
        # wait for the human's turn
        for _ in range(60):
            if await pg.evaluate("window.__App.game && window.__App.game.current_player_index===0 && window.__App.game.turn_state==='DRAW' && !window.__App.isAnimating"): break
            await pg.wait_for_timeout(500)
        await pg.screenshot(path=OUT + '2-table.png')
        box = await pg.locator('#gameCanvas').bounding_box(); T = lambda x, y: (box['x'] + x * box['width'] / 800, box['y'] + y * box['height'] / 310)
        await pg.mouse.click(*T(280, 80)); await pg.wait_for_timeout(1200)
        await pg.evaluate(MID); await pg.wait_for_timeout(500)
        await pg.screenshot(path=OUT + '3-midgame.png')
        print('state', await pg.evaluate("window.__App.game.turn_state"))
        await pg.evaluate(RIG)
        await pg.wait_for_timeout(1400); await pg.screenshot(path=OUT + '4-coins.png')
        await pg.wait_for_timeout(5000); await pg.screenshot(path=OUT + '5-showdown.png')
        if await pg.locator('#continue-to-scoreboard-btn').is_visible():
            await pg.click('#continue-to-scoreboard-btn'); await pg.wait_for_timeout(800)
            await pg.screenshot(path=OUT + '6-scoreboard.png')
        await pg.goto(URL + '/dashboard.html'); await pg.wait_for_timeout(900)
        await pg.screenshot(path=OUT + '7-dashboard.png')
        print('errors', errs); await b.close()

asyncio.run(main())
