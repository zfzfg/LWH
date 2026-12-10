#!/usr/bin/env node
/**
 * i18n length report (plan S14e): lists UI strings whose German text is much
 * longer than the English one, and strings in tight controls (buttons, tabs,
 * chips, segmented controls, menu items) above an absolute length budget.
 * The list is a checklist for the screenshot review (`pnpm test:ui:review`),
 * not a gate: long texts are fine where the layout wraps.
 *
 *   pnpm i18n:lengths            # report
 *   pnpm i18n:lengths --json     # machine-readable
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (lang) =>
  JSON.parse(fs.readFileSync(path.join(root, 'src', 'i18n', 'locales', `${lang}.json`), 'utf8'));

/** Flattens nested keys (`a.b.c`) to their string values. */
function flatten(node, prefix = '', out = new Map()) {
  for (const [key, value] of Object.entries(node)) {
    const id = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(id, value);
    else if (value && typeof value === 'object') flatten(value, id, out);
  }
  return out;
}

/** Visible length: interpolations count as 3 characters, markup as nothing. */
const visibleLength = (text) =>
  text.replace(/\{\{[^}]+\}\}/g, 'xxx').replace(/<[^>]+>/g, '').length;

/**
 * Keys that end up in tight controls, with their budget in characters at
 * Body size (≈ 7 px per character in a 120–160 px control).
 */
const TIGHT = [
  { pattern: /^shell\.toolbar\.(analyze|export)$/, budget: 14, where: 'toolbar button' },
  { pattern: /^shell\.inspector\.tabs\./, budget: 12, where: 'inspector tab (¼ of 280 px)' },
  { pattern: /^settings\.(tabs|panes)\./, budget: 12, where: 'settings tab' },
  { pattern: /^shell\.editor\.rhymeModes\./, budget: 10, where: 'segmented control' },
  {
    pattern: /^aiTab\.(nextLine|completeLine|rewriteLine|rhymesInContext)$/,
    budget: 22,
    where: 'AI task button (½ of inspector)',
  },
  { pattern: /^commands\./, budget: 40, where: 'menu item' },
  { pattern: /^rhymeKind\./, budget: 12, where: 'rhyme chip' },
  { pattern: /Placeholder$|placeholder$/, budget: 28, where: 'input placeholder' },
];

const de = flatten(load('de'));
const en = flatten(load('en'));
const rows = [];
for (const [key, deText] of de) {
  const enText = en.get(key) ?? '';
  const dl = visibleLength(deText);
  const el = visibleLength(enText);
  const ratio = el > 0 ? dl / el : 1;
  const tight = TIGHT.find((t) => t.pattern.test(key));
  const overBudget = tight && Math.max(dl, el) > tight.budget;
  const muchLonger = dl >= 12 && ratio >= 1.4;
  if (overBudget || muchLonger) {
    rows.push({
      key,
      de: deText,
      en: enText,
      deLength: dl,
      enLength: el,
      ratio: Number(ratio.toFixed(2)),
      budget: tight?.budget ?? null,
      where: tight?.where ?? null,
      reason: overBudget ? 'over budget' : 'DE ≥ 1.4 × EN',
    });
  }
}
rows.sort((a, b) => (a.reason === b.reason ? b.ratio - a.ratio : a.reason.localeCompare(b.reason)));

if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(rows, null, 2));
} else {
  console.log(`i18n length report – ${String(de.size)} keys, ${String(rows.length)} to check\n`);
  for (const row of rows) {
    const budget = row.budget ? ` budget ${String(row.budget)} (${row.where})` : '';
    console.log(
      `${row.reason.padEnd(14)} ${row.key}  DE ${String(row.deLength)} / EN ${String(row.enLength)} (×${String(row.ratio)})${budget}`,
    );
    console.log(`               DE: ${row.de}\n               EN: ${row.en}`);
  }
}
