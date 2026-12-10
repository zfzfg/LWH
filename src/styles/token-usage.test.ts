import { describe, expect, it } from 'vitest';

/**
 * Design-system audit (plan S14e, §3.4–§3.7): the Tailwind theme is reset to
 * the LWH tokens (`index.css`), so utilities from the default scales silently
 * do nothing (`rounded`, `shadow-sm`, `text-sm` …) and colours outside the
 * tokens must not appear. Motion rules: never `transition-all`, never
 * `ease-in`. This test scans every component for such classes.
 */

/** Every component and module source (raw text), tests excluded. */
const SOURCES = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** The theme definitions (raw CSS) the utilities must resolve against. */
const THEME_CSS = Object.values(
  import.meta.glob<string>('./index.css', { query: '?raw', import: 'default', eager: true }),
).join('\n');

/** Classes from Tailwind's default theme that the LWH theme removed or forbids. */
const FORBIDDEN: { pattern: RegExp; why: string }[] = [
  { pattern: /(?<![\w-])rounded(?![\w[-])/, why: 'bare `rounded` has no radius token' },
  {
    pattern: /(?<![\w-])rounded-(xs|sm|md|lg|xl|2xl|3xl)(?![\w-])/,
    why: 'use rounded-control/panel/dialog',
  },
  {
    pattern: /(?<![\w-])shadow(-(xs|sm|md|lg|xl|2xl))?(?![\w[-])/,
    why: 'use shadow-overlay (floating layers only)',
  },
  { pattern: /(?<![\w-])text-(xs|sm|base|lg|[2-9]?xl)(?![\w-])/, why: 'use the type scale tokens' },
  {
    pattern:
      /(?<![\w-])(bg|text|border|fill|stroke)-(white|black|(slate|gray|zinc|neutral|red|blue|green|yellow)-\d+)(?![\w-])/,
    why: 'colours only from tokens',
  },
  { pattern: /(?<![\w-])transition-all(?![\w-])/, why: 'never transition: all (§3.7)' },
  { pattern: /(?<![\w-])ease-in(?![\w-])/, why: 'never ease-in (§3.7)' },
];

/** Lines that carry class lists (JSX attributes, `cn(...)`, `*Class` constants). */
const CLASS_CONTEXT = /className=|cn\(|Class\s*=|Class:|class:/;

describe('design tokens are the only theme (S14e)', () => {
  it('uses no utilities from removed Tailwind scales', () => {
    const offences: string[] = [];
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    for (const [file, source] of Object.entries(SOURCES)) {
      const lines = source.split('\n');
      let inClassBlock = 0;
      lines.forEach((line, index) => {
        if (CLASS_CONTEXT.test(line)) inClassBlock = 4;
        if (inClassBlock <= 0) return;
        inClassBlock--;
        const code = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
        for (const { pattern, why } of FORBIDDEN) {
          if (pattern.test(code)) {
            offences.push(`${file}:${String(index + 1)} ${why}: ${line.trim()}`);
          }
        }
      });
    }
    expect(offences).toEqual([]);
  });

  it('only uses animations and type sizes that the theme defines', () => {
    const defined = (prefix: string) =>
      new Set(
        [...THEME_CSS.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+)\\s*:`, 'g'))].map((m) => m[1]),
      );
    const animations = defined('animate');
    const sizes = defined('text');
    const colors = defined('color');
    // Non-size `text-*` utilities (alignment, wrapping, overflow).
    const layout = new Set([
      'left',
      'right',
      'center',
      'justify',
      'start',
      'end',
      'ellipsis',
      'clip',
      'wrap',
      'nowrap',
      'balance',
      'pretty',
    ]);
    const offences: string[] = [];
    for (const [file, source] of Object.entries(SOURCES)) {
      for (const line of source.split('\n')) {
        if (!CLASS_CONTEXT.test(line)) continue;
        for (const [, name] of line.matchAll(/(?<![\w-])animate-([a-z][a-z0-9-]*)(?![\w-])/g)) {
          if (name && !animations.has(name)) offences.push(`${file}: animate-${name}`);
        }
        for (const [, name] of line.matchAll(/(?<![\w-])text-([a-z][a-z0-9-]*)(?=[\s'"`/]|$)/g)) {
          if (!name || layout.has(name) || sizes.has(name) || colors.has(name)) continue;
          offences.push(`${file}: text-${name}`);
        }
      }
    }
    expect(animations.size).toBeGreaterThan(0);
    expect(offences).toEqual([]);
  });
});
