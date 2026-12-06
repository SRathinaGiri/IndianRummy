// Copies the PWA's runtime files into www/ for Capacitor (Android) and Electron (Windows).
// The game's source lives in app/; the repo root holds the download page and legacy/ the old PWA.
import { cpSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(repoRoot, 'app'); // the game's source files
const out = join(repoRoot, 'www');

// Every file in app/ is part of the game, so copy them all: a hand-kept list once missed a new
// module (save-deal.js in v2.6.0), which stopped the whole game loading in the Android and Windows apps.
const FILES = readdirSync(root).filter(f => statSync(join(root, f)).isFile());

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of FILES) cpSync(join(root, f), join(out, f));

// Safety net: every module that a copied script imports must be in www/ too.
for (const f of FILES.filter(f => f.endsWith('.js'))) {
  const src = readFileSync(join(out, f), 'utf8');
  for (const m of src.matchAll(/^\s*import\s[^'"]*['"](\.\/[^'"]+)['"]/gm)) {
    if (!existsSync(join(out, m[1]))) throw new Error(`${f} imports ${m[1]}, which is not in www/`);
  }
}
console.log(`Copied ${FILES.length} files to www/`);
