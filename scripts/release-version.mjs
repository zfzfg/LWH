#!/usr/bin/env node
// `pnpm release:version <x.y.z> [--no-git]` (plan S15): one version source.
//
// - package.json is the source of truth (tauri.conf.json reads it via
//   "version": "../package.json"); the Cargo workspace version and the
//   workspace entries in Cargo.lock follow,
// - CHANGELOG.md: "## [Unreleased]" becomes "## [x.y.z] - YYYY-MM-DD" with a
//   fresh empty Unreleased section above,
// - then a local commit `chore(release): vX.Y.Z` and a local tag `vX.Y.Z`.
//   Nothing is pushed – pushing the tag starts the release workflow and stays
//   a deliberate step (docs/RELEASING.md).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = (process.argv[2] ?? '').replace(/^v/, '');
const noGit = process.argv.includes('--no-git');
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('usage: pnpm release:version <major.minor.patch> [--no-git]');
  process.exit(1);
}
const file = (...parts) => path.join(ROOT, ...parts);
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

if (!noGit) {
  if (git('status', '--porcelain') !== '') {
    console.error('working tree not clean – commit or stash first');
    process.exit(1);
  }
  if (git('tag', '--list', `v${version}`) !== '') {
    console.error(`tag v${version} exists already`);
    process.exit(1);
  }
}

const pkgPath = file('package.json');
const pkg = fs.readFileSync(pkgPath, 'utf8');
const previous = JSON.parse(pkg).version;
fs.writeFileSync(pkgPath, pkg.replace(/"version": "[^"]+"/, `"version": "${version}"`));

const cargoPath = file('Cargo.toml');
const cargo = fs.readFileSync(cargoPath, 'utf8');
const nextCargo = cargo.replace(
  /(\[workspace\.package\][^[]*?\nversion = )"[^"]+"/,
  `$1"${version}"`,
);
if (nextCargo === cargo && previous !== version) throw new Error('workspace version not found');
fs.writeFileSync(cargoPath, nextCargo);

const lockPath = file('Cargo.lock');
const lock = fs.readFileSync(lockPath, 'utf8');
fs.writeFileSync(
  lockPath,
  lock.replace(
    /(\[\[package\]\]\nname = "(?:lwh|lwh-core)"\nversion = )"[^"]+"/g,
    `$1"${version}"`,
  ),
);

const changelogPath = file('CHANGELOG.md');
const changelog = fs.readFileSync(changelogPath, 'utf8');
const date = new Date().toISOString().slice(0, 10);
if (!changelog.includes('## [Unreleased]'))
  throw new Error('CHANGELOG.md has no Unreleased section');
fs.writeFileSync(
  changelogPath,
  changelog.replace('## [Unreleased]', `## [Unreleased]\n\n## [${version}] - ${date}`),
);

console.log(`version ${previous} → ${version}`);
if (!noGit) {
  git('add', 'package.json', 'Cargo.toml', 'Cargo.lock', 'CHANGELOG.md');
  git('commit', '-m', `chore(release): v${version}`);
  git('tag', '-a', `v${version}`, '-m', `LWH ${version}`);
  console.log(
    `committed and tagged v${version} locally – push with: git push origin main v${version}`,
  );
}
