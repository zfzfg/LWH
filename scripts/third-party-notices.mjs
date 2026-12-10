#!/usr/bin/env node
// Third-party inventory for LWH (plan S15, §4.5).
//
//   node scripts/third-party-notices.mjs            # rewrite the generated part of docs/THIRD_PARTY_NOTICES.md
//   node scripts/third-party-notices.mjs --check    # fail if it is stale (release workflow)
//   node scripts/third-party-notices.mjs --licenses <file>
//                                                   # collect every licence text (bundle + portable ZIP)
//
// Rust: every crate the shipped binary links on any release platform
// (`cargo metadata --filter-platform` for Windows, macOS x64/arm64 and Linux;
// normal dependencies of `lwh` and `lwh-core` with default features – `ml`
// included since S14c). Build- and dev-only crates are not shipped and not
// listed. JavaScript: the runtime `dependencies` of package.json and their
// runtime dependencies (build tools such as Tailwind are excluded: they emit
// CSS, not code). Data and fonts stay hand-written in the notices file.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTICES = path.join(ROOT, 'docs', 'THIRD_PARTY_NOTICES.md');
const START = '<!-- generated:start (scripts/third-party-notices.mjs) -->';
const END = '<!-- generated:end -->';
const TARGETS = {
  'x86_64-pc-windows-msvc': 'Windows',
  'x86_64-apple-darwin': 'macOS',
  'aarch64-apple-darwin': 'macOS',
  'x86_64-unknown-linux-gnu': 'Linux',
};
/** Runtime dependencies that only run at build time (CSS generation). */
const JS_BUILD_ONLY = new Set(['tailwindcss', '@tailwindcss/vite']);
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright|unlicense)([-._].*)?$/i;

function cargoMetadata(target) {
  const out = execFileSync(
    'cargo',
    ['metadata', '--format-version', '1', '--locked', '--filter-platform', target],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  return JSON.parse(out);
}

function rustCrates() {
  const crates = new Map(); // id -> { name, version, license, repository, dir, platforms:Set }
  for (const [target, platform] of Object.entries(TARGETS)) {
    const meta = cargoMetadata(target);
    const packages = new Map(meta.packages.map((p) => [p.id, p]));
    const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
    const members = new Set(meta.workspace_members);
    const roots = meta.packages
      .filter((p) => members.has(p.id) && (p.name === 'lwh' || p.name === 'lwh-core'))
      .map((p) => p.id);
    const seen = new Set();
    const queue = [...roots];
    while (queue.length > 0) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      const node = nodes.get(id);
      if (!node) continue;
      for (const dep of node.deps) {
        const normal = dep.dep_kinds.some((kind) => kind.kind === null);
        if (normal) queue.push(dep.pkg);
      }
    }
    for (const id of seen) {
      if (members.has(id)) continue;
      const pkg = packages.get(id);
      if (!pkg) continue;
      const key = `${pkg.name}@${pkg.version}`;
      const entry = crates.get(key) ?? {
        name: pkg.name,
        version: pkg.version,
        license: pkg.license ?? (pkg.license_file ? `see ${pkg.license_file}` : 'unknown'),
        repository: pkg.repository ?? pkg.homepage ?? `https://crates.io/crates/${pkg.name}`,
        dir: path.dirname(pkg.manifest_path),
        platforms: new Set(),
      };
      entry.platforms.add(platform);
      crates.set(key, entry);
    }
  }
  return [...crates.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Node-style lookup of `name` from a (real) package directory. */
function findPackageDir(fromDir, name) {
  let dir = fromDir;
  for (;;) {
    const candidate =
      path.basename(dir) === 'node_modules'
        ? path.join(dir, name)
        : path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return fs.realpathSync(candidate);
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && typeof pkg.license.type === 'string') return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type ?? l).join(' OR ');
  return 'unknown';
}

function repositoryOf(pkg) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  if (!repo) return pkg.homepage ?? `https://www.npmjs.com/package/${pkg.name}`;
  return repo
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^github:/, 'https://github.com/');
}

function jsPackages() {
  const root = readJson(path.join(ROOT, 'package.json'));
  const found = new Map();
  const queue = Object.keys(root.dependencies ?? {})
    .filter((name) => !JS_BUILD_ONLY.has(name))
    .map((name) => [ROOT, name]);
  while (queue.length > 0) {
    const [from, name] = queue.shift();
    const dir = findPackageDir(from, name);
    if (!dir) continue;
    const pkg = readJson(path.join(dir, 'package.json'));
    const key = `${pkg.name}@${pkg.version}`;
    if (found.has(key)) continue;
    found.set(key, {
      name: pkg.name,
      version: pkg.version,
      license: licenseOf(pkg),
      repository: repositoryOf(pkg),
      dir,
    });
    for (const dep of Object.keys(pkg.dependencies ?? {})) queue.push([dir, dep]);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function cell(text) {
  return String(text).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function licenseSummary(items) {
  const counts = new Map();
  for (const item of items) counts.set(item.license, (counts.get(item.license) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([license, count]) => `${cell(license)} (${count})`)
    .join(' · ');
}

function generate() {
  const rust = rustCrates();
  const js = jsPackages();
  const lines = [
    START,
    '',
    '## Rust-Abhängigkeiten (vollständig, generiert)',
    '',
    `Alle ${rust.length} Crates, die das ausgelieferte Programm auf mindestens einer Release-Plattform linkt (Standard-Features inkl. \`ml\`). Erzeugt mit \`node scripts/third-party-notices.mjs\` aus \`Cargo.lock\`; die Lizenztexte liegen jedem Release als \`THIRD_PARTY_LICENSES.txt\` bei.`,
    '',
    `Lizenzen: ${licenseSummary(rust)}`,
    '',
    '| Crate | Version | Lizenz | Plattformen | Quelle |',
    '| --- | --- | --- | --- | --- |',
    ...rust.map((c) => {
      const label = c.platforms.size === 3 ? 'alle' : [...c.platforms].sort().join(', ');
      return `| \`${c.name}\` | ${c.version} | ${cell(c.license)} | ${label} | <${cell(c.repository)}> |`;
    }),
    '',
    '## JavaScript-Abhängigkeiten (vollständig, generiert)',
    '',
    `Alle ${js.length} npm-Pakete, deren Code im Frontend-Bundle landen kann (Laufzeit-\`dependencies\` aus \`package.json\` und deren Abhängigkeiten; reine Build-Werkzeuge wie Tailwind ausgenommen).`,
    '',
    `Lizenzen: ${licenseSummary(js)}`,
    '',
    '| Paket | Version | Lizenz | Quelle |',
    '| --- | --- | --- | --- |',
    ...js.map(
      (p) => `| \`${p.name}\` | ${p.version} | ${cell(p.license)} | <${cell(p.repository)}> |`,
    ),
    '',
    END,
  ];
  return { text: lines.join('\n'), rust, js };
}

function licenseTexts(items) {
  const byText = new Map();
  for (const item of items) {
    let files = [];
    try {
      files = fs
        .readdirSync(item.dir)
        .filter((f) => LICENSE_FILE.test(f) && fs.statSync(path.join(item.dir, f)).isFile());
    } catch {
      files = [];
    }
    if (files.length === 0) {
      const key = `(no licence file shipped in the package; declared licence: ${item.license})`;
      byText.set(key, [...(byText.get(key) ?? []), `${item.name} ${item.version}`]);
      continue;
    }
    for (const file of files.sort()) {
      const text = fs
        .readFileSync(path.join(item.dir, file), 'utf8')
        .replace(/\r\n?/g, '\n')
        .trim();
      byText.set(text, [...(byText.get(text) ?? []), `${item.name} ${item.version} (${file})`]);
    }
  }
  return byText;
}

function writeLicenses(outFile, rust, js) {
  // Registry sources must exist locally to read their licence files.
  execFileSync('cargo', ['fetch', '--locked'], { cwd: ROOT, stdio: 'inherit' });
  const parts = [
    'LWH – Third-Party Licenses',
    '==========================',
    '',
    'LWH itself is licensed under the MIT License (see LICENSE).',
    'Fonts and data files: see THIRD_PARTY_NOTICES.md.',
    'Below: the licence texts of every Rust crate and npm package that ships',
    'in LWH, grouped by identical text.',
    '',
  ];
  const groups = licenseTexts([...rust, ...js]);
  for (const [text, users] of groups) {
    parts.push('-'.repeat(78), `Used by: ${users.join(', ')}`, '-'.repeat(78), '', text, '');
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, parts.join('\n'), 'utf8');
  console.log(`wrote ${outFile} (${groups.size} distinct texts)`);
}

const args = process.argv.slice(2);
const { text, rust, js } = generate();
const licensesAt = args.indexOf('--licenses');
if (licensesAt >= 0) {
  const out = args[licensesAt + 1];
  if (!out) throw new Error('--licenses needs an output file');
  writeLicenses(path.resolve(out), rust, js);
} else {
  const current = fs.readFileSync(NOTICES, 'utf8').replace(/\r\n/g, '\n');
  const start = current.indexOf(START);
  const end = current.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`markers missing in ${NOTICES}`);
  const next = current.slice(0, start) + text + current.slice(end + END.length);
  if (args.includes('--check')) {
    if (next !== current) {
      console.error('docs/THIRD_PARTY_NOTICES.md is stale – run `pnpm notices`.');
      process.exit(1);
    }
    console.log(
      `third-party notices up to date (${rust.length} crates, ${js.length} npm packages)`,
    );
  } else {
    fs.writeFileSync(NOTICES, next, 'utf8');
    console.log(`updated ${NOTICES} (${rust.length} crates, ${js.length} npm packages)`);
  }
}
