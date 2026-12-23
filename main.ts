// Sunset Kart Grand Prix — make.fun entry point (Node standard library only).
// Copies the static game/ folder and the screenshots/ images beside this file to
// MAKEFUN_OUTPUT_DIR (or /output in the grader) and writes dossier.json there with
// the vendored make.fun library. Dotfiles are skipped; screenshots copy image
// files only. Running it twice produces byte-identical output.

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function copyTree(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const name of readdirSync(src).sort()) {
    if (name.startsWith('.')) continue;
    const from = join(src, name);
    const to = join(dst, name);
    if (statSync(from).isDirectory()) copyTree(from, to);
    else copyFileSync(from, to);
  }
}

mkdirSync(out, { recursive: true });
copyTree(join(here, 'game'), join(out, 'game'));
const shotsOut = join(out, 'screenshots');
mkdirSync(shotsOut, { recursive: true });
const shotsIn = join(here, 'screenshots');
if (existsSync(shotsIn)) {
  for (const name of readdirSync(shotsIn).sort()) {
    if (name.startsWith('.')) continue;
    if (!/\.(png|jpe?g)$/i.test(name)) continue;
    const from = join(shotsIn, name);
    if (statSync(from).isFile()) copyFileSync(from, join(shotsOut, name));
  }
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
console.log('dossier.json written to ' + out);
