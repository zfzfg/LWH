import type { Section } from '@/lib/project/types';

/** Search options of the find bar (S07). */
export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

/** A match inside one section's lyrics (UTF-16 offsets). */
export interface FindMatch {
  sectionId: string;
  from: number;
  to: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Plain-text search pattern (no regex syntax for users), Unicode-aware word bounds. */
export function searchPattern(query: string, options: FindOptions): RegExp | null {
  if (query === '') return null;
  const body = escapeRegExp(query);
  const source = options.wholeWord
    ? `(?<![\\p{L}\\p{M}\\p{N}_])${body}(?![\\p{L}\\p{M}\\p{N}_])`
    : body;
  return new RegExp(source, `gu${options.caseSensitive ? '' : 'i'}`);
}

/** All matches in a text, in order. */
export function matchesIn(text: string, query: string, options: FindOptions): [number, number][] {
  const pattern = searchPattern(query, options);
  if (!pattern) return [];
  const result: [number, number][] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[0].length === 0) continue;
    result.push([match.index, match.index + match[0].length]);
  }
  return result;
}

/** All matches across sections in song order. */
export function findMatches(
  sections: readonly Pick<Section, 'id' | 'lyrics'>[],
  query: string,
  options: FindOptions,
): FindMatch[] {
  return sections.flatMap((section) =>
    matchesIn(section.lyrics, query, options).map(([from, to]) => ({
      sectionId: section.id,
      from,
      to,
    })),
  );
}

/** Replaces every match in `text`; returns the new text and the count. */
export function replaceAllIn(
  text: string,
  query: string,
  replacement: string,
  options: FindOptions,
): { text: string; count: number } {
  const pattern = searchPattern(query, options);
  if (!pattern) return { text, count: 0 };
  let count = 0;
  // A replacer function keeps `$&`, `$1` … in the replacement literal.
  const next = text.replace(pattern, () => {
    count += 1;
    return replacement;
  });
  return { text: next, count };
}

/**
 * Index of the match to select from a cursor position: the first match at
 * or after (`sectionIndex`, `offset`) in song order, wrapping around.
 */
export function nextMatchIndex(
  matches: readonly FindMatch[],
  sectionOrder: readonly string[],
  sectionId: string | null,
  offset: number,
  backwards = false,
): number {
  if (matches.length === 0) return -1;
  const orderOf = (id: string) => sectionOrder.indexOf(id);
  const cursorSection = sectionId ? orderOf(sectionId) : -1;
  const isAfter = (m: FindMatch) => {
    const o = orderOf(m.sectionId);
    return o > cursorSection || (o === cursorSection && m.from >= offset);
  };
  if (!backwards) {
    const index = matches.findIndex(isAfter);
    return index >= 0 ? index : 0;
  }
  const isBefore = (m: FindMatch) => {
    const o = orderOf(m.sectionId);
    return o < cursorSection || (o === cursorSection && m.to <= offset);
  };
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    if (match && isBefore(match)) return i;
  }
  return matches.length - 1;
}
