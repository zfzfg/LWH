import { useSyncExternalStore } from 'react';
import { translate } from '@/i18n';
import type { SectionColor, SectionTypeStyle, SectionTypes } from '@/lib/backend/types';
import type { SectionKind } from '@/lib/project/types';

/**
 * Section types adjusted by hand (S15, user request): display name, colour
 * and the default bars per line of new sections, per kind. Projects keep
 * storing only the kind (`.lwh` unchanged); the adjustments are an app
 * setting (`settings.sectionTypes`) mirrored here so non-React helpers
 * (default names, new sections) see the same values as the UI.
 */

/** Every section kind in display order. */
export const SECTION_KINDS: readonly SectionKind[] = [
  'intro',
  'verse',
  'preChorus',
  'hook',
  'bridge',
  'drop',
  'outro',
];

/** Palette entries in picker order (all backed by `--lwh-section-*` tokens). */
export const SECTION_COLORS: readonly SectionColor[] = [
  'sand',
  'sky',
  'lime',
  'amber',
  'rose',
  'coral',
  'sage',
  'violet',
  'teal',
];

/** Built-in colour per kind (plan §3.4). */
export const DEFAULT_SECTION_COLOR: Record<SectionKind, SectionColor> = {
  intro: 'sand',
  verse: 'sky',
  preChorus: 'lime',
  hook: 'amber',
  bridge: 'rose',
  drop: 'coral',
  outro: 'sage',
};

/** Token per palette entry; the seven originals keep their kind tokens. */
const COLOR_TOKEN: Record<SectionColor, string> = {
  sand: 'intro',
  sky: 'verse',
  lime: 'pre-chorus',
  amber: 'hook',
  rose: 'bridge',
  coral: 'drop',
  sage: 'outro',
  violet: 'violet',
  teal: 'teal',
};

const EMPTY_STYLE: SectionTypeStyle = { label: '', color: null, barsPerLine: null };

let current: Partial<SectionTypes> = {};
let version = 0;
const listeners = new Set<() => void>();

/** Replaces the active adjustments (called by the settings store). */
export function setSectionTypes(types: Partial<SectionTypes> | undefined): void {
  const next = types ?? {};
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  version += 1;
  for (const listener of listeners) listener();
}

/** Adjustments of one kind (empty = all defaults). */
export function sectionTypeStyle(kind: SectionKind): SectionTypeStyle {
  return current[kind] ?? EMPTY_STYLE;
}

/** Translated built-in name of a kind (ignores adjustments). */
export function defaultSectionKindLabel(kind: SectionKind): string {
  return translate(`sections.${kind}`);
}

/** Display name of a kind: the custom name if set, else the translation. */
export function sectionKindLabel(kind: SectionKind): string {
  const label = sectionTypeStyle(kind).label.trim();
  return label === '' ? defaultSectionKindLabel(kind) : label;
}

/** Palette entry of a kind (custom or built-in). */
export function sectionColorChoice(kind: SectionKind): SectionColor {
  return sectionTypeStyle(kind).color ?? DEFAULT_SECTION_COLOR[kind];
}

/** CSS colour of a palette entry. */
export function paletteColor(color: SectionColor): string {
  return `var(--lwh-section-${COLOR_TOKEN[color]})`;
}

/** CSS colour of a section kind (plan §3.4); always shown with a label. */
export function sectionColor(kind: SectionKind): string {
  return paletteColor(sectionColorChoice(kind));
}

/** Block fill: section colour at 22 % (dark) / 16 % (light). */
export function sectionFill(kind: SectionKind): string {
  return `color-mix(in srgb, ${sectionColor(kind)} var(--lwh-section-fill), transparent)`;
}

/** Bars per line for a new section of this kind (D13: 1 unless adjusted). */
export function defaultBarsPerLine(kind: SectionKind): 0.5 | 1 | 2 {
  const bars = sectionTypeStyle(kind).barsPerLine;
  return bars === 0.5 || bars === 2 ? bars : 1;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Re-renders the caller when the section-type adjustments change; returns a
 * version number (use the plain helpers above for the values).
 */
export function useSectionTypesVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
}
