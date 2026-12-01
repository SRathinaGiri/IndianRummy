// Copies the PWA's runtime files into www/ for Capacitor (Android) and Electron (Windows).
// The game's source lives in app/; the repo root holds the download page and legacy/ the old PWA.
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(repoRoot, 'app'); // the game's source files
const out = join(repoRoot, 'www');

const FILES = [
  'index.html', 'how-to-play.html', 'dashboard.html', 'style.css', 'manifest.json', 'sw.js',
  'main-v2.js', 'rummy-logic.js', 'config.js', 'ui.js', 'drawing-v2.js', 'dashboard.js', 'coins.js', 'coin-fx.js',
  'cards.png', 'joker.png', 'card-back.png', 'icon-192x192.png', 'icon-512x512.png',
  'shuffle.mp3', 'draw.mp3', 'discard.mp3', 'meld.mp3', 'declare.mp3', 'win.mp3', 'error.mp3', 'click.mp3',
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) {
  const src = join(root, f);
  if (!existsSync(src)) throw new Error(`Missing web asset: ${f}`);
  cpSync(src, join(out, f));
}
console.log(`Copied ${FILES.length} files to www/`);
