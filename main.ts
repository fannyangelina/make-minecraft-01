// Topsy-Turvy Isles — entry program.
//
// The game is the static `game/` folder beside this file: game/index.html loads plain
// <script> tags plus one vendored three.js, so it plays from any static server with no
// build step and no network requests.
//
// This program assembles the submission: it copies `game/` and `screenshots/` into the
// output directory, checks them against the judge's caps, and writes `dossier.json` with
// `buildDossier` from the vendored make.fun library.
//
//   node main.ts                                  # writes /output
//   MAKEFUN_OUTPUT_DIR=out node main.ts           # writes ./out instead

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const GAME_MAX_FILES = 993;
const GAME_MAX_BYTES = 48 * 1024 * 1024;
const SCREENSHOT_MAX_COUNT = 4;
const SCREENSHOT_MAX_BYTES = 256 * 1024;
const TEXT_MAX_BYTES = 160 * 1024;

/** Copy a directory tree, returning how many files were copied. */
function copyTree(from: string, to: string): number {
  let files = 0;
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) files += copyTree(source, target);
    else {
      copyFileSync(source, target);
      files += 1;
    }
  }
  return files;
}

function bytesIn(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    total += entry.isDirectory() ? bytesIn(path) : statSync(path).size;
  }
  return total;
}

// ---- the game must be present, and inside the caps, before anything is copied
const gameDir = join(root, 'game');
if (!existsSync(join(gameDir, 'index.html'))) {
  throw new Error('game/index.html is missing — the game folder must ship with the entry');
}

mkdirSync(out, { recursive: true });

const gameFiles = copyTree(gameDir, join(out, 'game'));
const gameBytes = bytesIn(join(out, 'game'));
if (gameFiles > GAME_MAX_FILES) {
  throw new Error(`game/ has ${gameFiles} files, over the ${GAME_MAX_FILES} cap`);
}
if (gameBytes > GAME_MAX_BYTES) {
  throw new Error(`game/ is ${gameBytes} bytes, over the ${GAME_MAX_BYTES} cap`);
}

// ---- screenshots: real renders, the first by name is the cover
const shotsDir = join(root, 'screenshots');
const shotsOut = join(out, 'screenshots');
mkdirSync(shotsOut, { recursive: true });

const shots = existsSync(shotsDir)
  ? readdirSync(shotsDir)
      .filter((name) => /\.(png|jpe?g)$/i.test(name))
      .sort()
  : [];

if (shots.length < 3 || shots.length > SCREENSHOT_MAX_COUNT) {
  throw new Error(`screenshots/ needs 3 or 4 images, found ${shots.length}`);
}

for (const name of shots) {
  const source = join(shotsDir, name);
  const size = statSync(source).size;
  if (size > SCREENSHOT_MAX_BYTES) {
    throw new Error(`screenshots/${name} is ${size} bytes, over the 256 KiB cap`);
  }
  copyFileSync(source, join(shotsOut, name));
}

// ---- the dossier, describing what actually landed in the output directory
const dossier = buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: { max: SCREENSHOT_MAX_COUNT, max_bytes: SCREENSHOT_MAX_BYTES },
  game_max_files: GAME_MAX_FILES,
  game_max_bytes: GAME_MAX_BYTES,
  game_path_max_bytes: 1000,
});

writeFileSync(join(out, 'dossier.json'), dossier);

console.log(
  `Topsy-Turvy Isles: ${gameFiles} game files (${(gameBytes / 1024).toFixed(0)} KiB), ` +
    `${shots.length} screenshots, dossier ${dossier.length} bytes -> ${join(out, 'dossier.json')}`,
);
