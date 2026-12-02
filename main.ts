// main.ts — hands Sunset Ridge Grand Prix in to make.fun (Node 22).
// The game itself is plain static files under game/ (game/index.html and
// its ES modules, no library, no network request). This program copies
// game/ and screenshots/ from beside this file into /output — or into
// MAKEFUN_OUTPUT_DIR when that is set, for local runs — and writes
// /output/dossier.json, the summary the judge reads, using the vendored
// make.fun library. Screenshots are real renders of the game's own code.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier, DossierError,
  GAME_PATH_MAX_BYTES, type DossierCaps,
} from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's caps: text_max_bytes shapes the dossier's bytes; the rest
// refuse an entry the scorer would refuse (more than 4 screenshots or one
// over 256 KiB; more than 993 files in game/ or 48 MiB of game files in
// all, or a path under game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: GAME_PATH_MAX_BYTES,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; list every one so a local run
  // shows the whole picture before anything is submitted.
  for (const line of everyRefusal(out, 'game', caps)) console.error(line);
  process.exitCode = 1;
}

// Every refusal buildDossier would make of `dir` under `caps`, one line
// each. It reads only directory listings and each screenshot's first bytes.
function everyRefusal(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const num = (v: number): string => v.toLocaleString('en-US');
  const capFor = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined =>
    (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDir = (path: string): boolean => {
    try { return lstatSync(path).isDirectory(); } catch { return false; }
  };
  const list = (path: string, shown: string) => {
    try { return readdirSync(path, { withFileTypes: true }); }
    catch { found.push(`dossier: ${shown} cannot be read`); return []; }
  };

  const treeDir = join(dir, root);
  const maxEntries = capFor('max_files') ?? Infinity;
  const maxTreeBytes = capFor('max_bytes') ?? Infinity;
  const maxPathBytes = capFor('path_max_bytes') ?? GAME_PATH_MAX_BYTES;
  if (!isDir(treeDir)) {
    found.push(`dossier: ${root}/ is missing or not a directory (it holds static files, its index.html at its root)`);
    return found;
  }
  const files: { path: string; bytes: number }[] = [];
  const under = new Map<string, number>();
  const longPaths: string[] = [];
  let entries = 0;
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    for (const e of list(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? `${root}/` : `${root}/${rel}/`)) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      if (Buffer.byteLength(path) > maxPathBytes) {
        longPaths.push(`dossier cap: ${root}/${path} is a path of ${num(Buffer.byteLength(path))} bytes (max ${num(maxPathBytes)})`);
      }
      entries++;
      const top = path.split('/')[0]!;
      const st = lstatSync(join(treeDir, path));
      if (st.isDirectory()) stack.push(path);
      else if (st.isFile()) files.push({ path, bytes: st.size });
      else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
      if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
    }
  }
  found.push(...longPaths.slice(0, 5));
  if (longPaths.length > 5) found.push(`dossier cap: ... and ${num(longPaths.length - 5)} more paths under ${root}/ over ${num(maxPathBytes)} bytes`);
  if (entries > maxEntries) {
    const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map(([top, count]) => `${root}/${top}/ (${num(count)})`);
    found.push(`dossier cap: ${root}/ has ${num(entries)} files and directories (max ${num(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
  }
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > maxTreeBytes) {
    found.push(`dossier cap: ${root}/ holds ${num(total)} bytes in all (max ${num(maxTreeBytes)})`);
  }
  // Screenshots: at most 4, each a PNG or JPEG under the cap.
  const shotsDir = join(dir, 'screenshots');
  if (isDir(shotsDir)) {
    const shots = list(shotsDir, 'screenshots/').filter((e) => e.isFile());
    const maxShots = caps.screenshots?.max ?? 4;
    const maxShotBytes = caps.screenshots?.max_bytes ?? 262144;
    if (shots.length > maxShots) found.push(`dossier cap: ${shots.length} screenshots (max ${maxShots})`);
    if (shots.length === 0) found.push('dossier: screenshots/ holds no screenshot');
    for (const s of shots) {
      const st = lstatSync(join(shotsDir, s.name));
      if (st.size > maxShotBytes) found.push(`dossier cap: screenshots/${s.name} is ${num(st.size)} bytes (max ${num(maxShotBytes)})`);
      if (!/\.(png|jpe?g)$/i.test(s.name)) found.push(`dossier: screenshots/${s.name} is not a PNG or JPEG`);
    }
  } else {
    found.push('dossier: screenshots/ is missing');
  }
  return found;
}
