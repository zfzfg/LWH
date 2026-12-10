#!/usr/bin/env node
// Prints the CHANGELOG.md section of one version (release notes for the
// GitHub release and `latest.json`, plan S15):
//   node scripts/changelog-notes.mjs 1.2.0 [--out notes.md]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Body of `## [version]` up to the next `## ` heading (without link refs). */
export function notesFor(changelog, version) {
  const lines = changelog.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start < 0) return null;
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('## ') || /^\[[^\]]+\]:\s/.test(line)) break;
    body.push(line);
  }
  return body.join('\n').trim();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = (process.argv[2] ?? '').replace(/^v/, '');
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const notes = notesFor(changelog, version);
  if (!notes) {
    console.error(`CHANGELOG.md has no section for ${version}`);
    process.exit(1);
  }
  const at = process.argv.indexOf('--out');
  if (at >= 0 && process.argv[at + 1]) fs.writeFileSync(process.argv[at + 1], `${notes}\n`);
  else process.stdout.write(`${notes}\n`);
}
