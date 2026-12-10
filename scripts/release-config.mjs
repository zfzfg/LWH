#!/usr/bin/env node
// Points the updater endpoint at the repository that builds the release
// (plan S15): `node scripts/release-config.mjs --repo <owner>/<repo>`.
// The release workflow runs it with `$GITHUB_REPOSITORY`, so forks and
// renamed repositories publish and update from themselves. The changelog
// API and portable download links derive from the same endpoint in Rust.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
const at = process.argv.indexOf('--repo');
const repo = at >= 0 ? process.argv[at + 1] : undefined;
if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
  console.error('usage: node scripts/release-config.mjs --repo <owner>/<repo>');
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const endpoint = `https://github.com/${repo}/releases/latest/download/latest.json`;
config.plugins.updater.endpoints = [endpoint];
fs.writeFileSync(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
console.log(`updater endpoint: ${endpoint}`);
