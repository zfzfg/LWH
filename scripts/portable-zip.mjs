#!/usr/bin/env node
// Windows portable ZIP (plan S15, concept 4.1):
//   node scripts/portable-zip.mjs [--target-dir target/release] [--out <dir>]
//
// Packs the release executable with its resources, `portable.flag`,
// `LIESMICH-portable.txt`, LICENSE and the third-party notices into
// `LWH_<version>_windows_x64-portable.zip` (name shared with the updater's
// download link in src-tauri/src/updates.rs). Never packs a `data/` folder
// (settings, keys) or ML models; the archive is checked after writing.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? path.resolve(args[at + 1]) : fallback;
};
const targetDir = option('--target-dir', path.join(ROOT, 'target', 'release'));
const outDir = option('--out', path.join(targetDir, 'bundle', 'portable'));
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const zipName = `LWH_${version}_windows_x64-portable.zip`;
// Windows' own bsdtar writes ZIP; Git-Bash puts GNU tar first in PATH.
const TAR =
  process.platform === 'win32'
    ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';

const exe = path.join(targetDir, 'lwh.exe');
const licenses = path.join(ROOT, 'target', 'licenses', 'THIRD_PARTY_LICENSES.txt');
for (const required of [exe, licenses]) {
  if (!fs.existsSync(required)) {
    console.error(`missing ${required} – run \`pnpm tauri build\` first`);
    process.exit(1);
  }
}

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'lwh-portable-'));
const folder = path.join(stage, `LWH-${version}-portable`);
fs.mkdirSync(path.join(folder, 'resources'), { recursive: true });
const copy = (from, to) => {
  fs.copyFileSync(from, path.join(folder, to));
};
copy(exe, 'lwh.exe');
copy(path.join(ROOT, 'src-tauri', 'resources', 'de_synonyms.tsv'), 'resources/de_synonyms.tsv');
copy(path.join(ROOT, 'src-tauri', 'portable', 'LIESMICH-portable.txt'), 'LIESMICH-portable.txt');
copy(path.join(ROOT, 'LICENSE'), 'LICENSE.txt');
copy(path.join(ROOT, 'docs', 'THIRD_PARTY_NOTICES.md'), 'THIRD_PARTY_NOTICES.md');
// User guides (S16): bundle resources next to the executable as well.
copy(path.join(ROOT, 'docs', 'USER_GUIDE.de.md'), 'USER_GUIDE.de.md');
copy(path.join(ROOT, 'docs', 'USER_GUIDE.en.md'), 'USER_GUIDE.en.md');
copy(licenses, 'THIRD_PARTY_LICENSES.txt');
fs.writeFileSync(
  path.join(folder, 'portable.flag'),
  'LWH portable mode: all data is stored in the "data" folder next to lwh.exe.\n',
);

fs.mkdirSync(outDir, { recursive: true });
const zipPath = path.join(outDir, zipName);
fs.rmSync(zipPath, { force: true });
// bsdtar (Windows 10+, GitHub runners) writes ZIP with `-a` from the extension.
execFileSync(TAR, ['-a', '-c', '-f', zipPath, '-C', stage, path.basename(folder)], {
  stdio: 'inherit',
});
fs.rmSync(stage, { recursive: true, force: true });

const listing = execFileSync(TAR, ['-t', '-f', zipPath], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean);
const forbidden = listing.filter(
  (entry) =>
    /(^|\/)data(\/|$)/.test(entry) || /\.(onnx|ort)$/i.test(entry) || /ai-keys/i.test(entry),
);
if (forbidden.length > 0) {
  console.error(`portable ZIP must not contain user data or models: ${forbidden.join(', ')}`);
  process.exit(1);
}
for (const needed of [
  'lwh.exe',
  'portable.flag',
  'LIESMICH-portable.txt',
  'resources/de_synonyms.tsv',
  'USER_GUIDE.de.md',
  'USER_GUIDE.en.md',
]) {
  if (!listing.some((entry) => entry.endsWith(needed))) {
    console.error(`portable ZIP is missing ${needed}`);
    process.exit(1);
  }
}
const size = (fs.statSync(zipPath).size / 1024 / 1024).toFixed(1);
console.log(`wrote ${zipPath} (${size} MiB, ${listing.length} entries)`);
