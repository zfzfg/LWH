import { describe, expect, it } from 'vitest';
import { blend, contrastRatio, multiply, parseHex } from './color';
import css from './tokens.css?raw';

/**
 * Contrast guarantees of the design tokens (plan §3.4, §3.9), checked against the
 * real `tokens.css` so a changed colour cannot silently break accessibility.
 */

function parseTokens(block: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of block.matchAll(/--lwh-([a-z0-9-]+):\s*(#[0-9a-f]{6});/gi)) {
    const [, name, value] = match;
    if (name && value) tokens.set(name, value.toLowerCase());
  }
  return tokens;
}

const [darkBlock = '', rest = ''] = css.split('@media (prefers-color-scheme: light)');
const lightBlock = rest.split('@media (prefers-contrast: more)')[0] ?? '';
const dark = parseTokens(darkBlock);
const light = new Map([...dark, ...parseTokens(lightBlock)]);

const themes = { dark, light } as const;
type Theme = keyof typeof themes;

function token(theme: Theme, name: string): string {
  const value = themes[theme].get(name);
  if (!value) throw new Error(`token --lwh-${name} missing in ${theme}`);
  return value;
}

function ratio(theme: Theme, fg: string, bg: string): number {
  return contrastRatio(parseHex(token(theme, fg)), parseHex(token(theme, bg)));
}

const SURFACES = ['bg-window', 'bg-sidebar', 'bg-surface', 'bg-raised', 'bg-overlay'];
const SECTIONS = [
  'intro',
  'verse',
  'pre-chorus',
  'hook',
  'bridge',
  'drop',
  'outro',
  'violet',
  'teal',
];
const MARKERS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `marker-${n}`);
const SECTION_FILL = { dark: 0.22, light: 0.16 } as const;
const SELECTION = { dark: 0.35, light: 0.22 } as const;

describe('tokens.css', () => {
  it('defines every token in both themes', () => {
    expect(dark.size).toBeGreaterThan(30);
    for (const name of dark.keys()) expect(light.has(name), name).toBe(true);
  });
});

describe.each(['dark', 'light'] as const)('%s theme contrast', (theme) => {
  it.each(SURFACES)('body text is readable on %s (≥ 4.5:1)', (surface) => {
    expect(ratio(theme, 'text-1', surface)).toBeGreaterThanOrEqual(11);
    expect(ratio(theme, 'text-2', surface)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(theme, 'text-3', surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SURFACES)('ink works as text and focus ring on %s', (surface) => {
    expect(ratio(theme, 'ink', surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SURFACES)('signal colours are readable on %s', (surface) => {
    for (const signal of ['danger', 'warning', 'success']) {
      expect(ratio(theme, signal, surface), signal).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(SURFACES)('control borders stand out from %s (≥ 3:1)', (surface) => {
    expect(ratio(theme, 'border-strong', surface)).toBeGreaterThanOrEqual(3);
  });

  it('primary button label is readable', () => {
    expect(ratio(theme, 'on-ink', 'ink-strong')).toBeGreaterThanOrEqual(4.5);
  });

  it.each(SECTIONS)('section colour %s works as text and as block label background', (kind) => {
    const name = `section-${kind}`;
    const surface = token(theme, 'bg-surface');
    expect(ratio(theme, name, 'bg-surface')).toBeGreaterThanOrEqual(4.5);
    const block = blend(parseHex(token(theme, name)), parseHex(surface), SECTION_FILL[theme]);
    expect(contrastRatio(parseHex(token(theme, 'text-1')), block)).toBeGreaterThanOrEqual(7);
  });

  it.each(MARKERS)('highlighter %s keeps rhyme words readable', (marker) => {
    const surface = parseHex(token(theme, 'bg-surface'));
    const color = parseHex(token(theme, marker));
    if (theme === 'light') {
      // Multiply underlay at 55 % with text-1 on top.
      const under = blend(multiply(surface, color), surface, 0.55);
      expect(contrastRatio(parseHex(token(theme, 'text-1')), under)).toBeGreaterThanOrEqual(7);
    } else {
      // Marker-coloured text on a 16 % underlay of the same colour.
      const under = blend(color, surface, 0.16);
      expect(contrastRatio(color, under)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('selected text stays readable', () => {
    const surface = parseHex(token(theme, 'bg-surface'));
    const selection = blend(parseHex(token(theme, 'ink')), surface, SELECTION[theme]);
    expect(contrastRatio(parseHex(token(theme, 'text-1')), selection)).toBeGreaterThanOrEqual(7);
  });
});

describe('stage window (always dark)', () => {
  const stage = (name: string) => ratio('dark', `stage-${name}`, 'stage-bg');

  it('ranks brightness by importance', () => {
    expect(stage('upcoming')).toBeGreaterThanOrEqual(17);
    expect(stage('sung')).toBeGreaterThanOrEqual(7);
    expect(stage('next')).toBeGreaterThanOrEqual(4.5);
    // Previous line: large text only (≥ 3:1).
    expect(stage('previous')).toBeGreaterThanOrEqual(3);
    expect(stage('upcoming')).toBeGreaterThan(stage('sung'));
    expect(stage('next')).toBeGreaterThan(stage('previous'));
  });
});
