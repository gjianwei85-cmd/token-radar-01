// main.ts — entrypoint of the token launch radar (Node 22, standard library only).
//
// What it does, in order:
//   1. locate the sealed snapshot (--input <file|dir>, default /input)
//   2. score it with the model in lib/model.ts and refuse a board the gate
//      would refuse, before anything is written
//   3. write board.json and data.js into the output directory
//   4. copy this repository's dashboard/ and screenshots/ beside them
//   5. write dossier.json last, with the vendored make.fun library, because
//      the scorer rebuilds it from the finished output and compares bytes
//
// The output directory is /output inside the grader's container; anywhere
// else, MAKEFUN_OUTPUT_DIR (or --output) names it:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// The dashboard is plain static files — dashboard/index.html, app.css and
// app.js — and reads the data.js written here. No framework, no network.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

// The gate's own limits (reference/gate.json), restated so a bad hand-in
// fails here with a readable reason instead of failing silently there.
const DOSSIER_TEXT_MAX = 65_536;
const DOSSIER_SHOTS = { max: 4, max_bytes: 524_288 };
const DOSSIER_DASHBOARD = { max_files: 400, max_bytes: 4_194_304 };
const SHOT_NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fail(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

/** Read a `--name value` or `--name=value` argument, else the fallback. */
function readArg(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const prefix = `--${name}=`;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === `--${name}` && i + 1 < args.length) return args[i + 1]!;
    if (args[i]!.startsWith(prefix)) return args[i]!.slice(prefix.length);
  }
  return fallback;
}

const inputPath = readArg('input', '/input');
const snapshotFile = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
if (!existsSync(snapshotFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${snapshotFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`,
  );
  process.exit(2);
}
const outDir = readArg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem !== null) fail(`the model wrote a board the gate refuses: ${problem}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Copy a directory's regular files one level deep; dotfiles stay behind. */
function copyTreeShallow(fromDir: string, toDir: string): string[] {
  const copied: string[] = [];
  if (!existsSync(fromDir)) return copied;
  mkdirSync(toDir, { recursive: true });
  for (const name of readdirSync(fromDir)) {
    if (name.startsWith('.')) continue;
    const source = join(fromDir, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(toDir, name));
    copied.push(name);
  }
  return copied;
}

copyTreeShallow(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyTreeShallow(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) {
  fail(`screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
}
for (const name of shots) {
  if (!SHOT_NAME_OK.test(name)) {
    fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  }
}

const dossier = buildDossier(outDir, {
  text_max_bytes: DOSSIER_TEXT_MAX,
  screenshots: DOSSIER_SHOTS,
  dashboard: DOSSIER_DASHBOARD,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (${shots.length} images) and dossier.json under ${outDir}\n`,
);
