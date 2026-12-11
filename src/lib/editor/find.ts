import type { Section } from '@/lib/project/types';

/**
 * Find & replace is insensitive to canonical equivalence (NFC vs NFD) only:
 * a precomposed query (é, U+00E9) matches decomposed text (e + combining
 * acute U+0301) and vice versa, including canonical reordering of combining
 * marks. Compatibility equivalents do NOT match: ß is not ss, the ﬁ ligature
 * is not fi, full-width forms are not ASCII.
 *
 * Searching runs on NFD-normalized text (chosen over NFC so that a match
 * ending before a combining mark survives: "e" and "cafe" still match in
 * decomposed "cafe\u0301"), but every reported offset is a UTF-16 offset
 * into the ORIGINAL text, and `replaceAllIn` leaves non-matching regions
 * byte-identical to the original text.
 *
 * Remaining limitation: a match covering only part of a single original
 * code point's decomposition is not reported, because the original text
 * has no separate code unit to slice there. Searching "e" in NFC text
 * "é" (one code point, U+00E9) finds nothing, and neither does searching
 * for the combining acute alone. In NFD text (e + U+0301 as two code
 * points) both parts match individually.
 */

/** Search options of the find bar (S07). */
export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
}

/** A match inside one section's lyrics (UTF-16 offsets into the original text). */
export interface FindMatch {
  sectionId: string;
  from: number;
  to: number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Plain-text search pattern (no regex syntax for users), Unicode-aware word
 * bounds. The query is NFD-normalized; the pattern is meant to run against
 * NFD-normalized text (see `normalizeWithMap`).
 */
export function searchPattern(query: string, options: FindOptions): RegExp | null {
  if (query === '') return null;
  const body = escapeRegExp(query.normalize('NFD'));
  const source = options.wholeWord
    ? `(?<![\\p{L}\\p{M}\\p{N}_])${body}(?![\\p{L}\\p{M}\\p{N}_])`
    : body;
  return new RegExp(source, `gu${options.caseSensitive ? '' : 'i'}`);
}

interface NormalizedText {
  normalized: string;
  /**
   * Normalized UTF-16 index -> original UTF-16 offset. Entries strictly
   * inside a normalization unit stay -1: a match boundary there would
   * cover only part of one original code point's decomposition (or part
   * of a reordered mark group), which cannot be sliced from the original,
   * so such matches are dropped by `matchesIn`.
   */
  indexMap: number[];
}

/**
 * NFD-normalizes `text` code point by code point, keeping units as fine
 * as possible: a new code point forms its own unit unless renormalizing
 * the previous unit together with it differs from the concatenation,
 * which happens when canonical reordering of combining marks crosses the
 * boundary. Reordering can cross more than one unit (a mark with a low
 * combining class must bubble past every preceding higher-class mark), so
 * the merge then expands leftwards over a suffix of units until the
 * concatenated units again equal the NFD form of the processed prefix.
 * Unit boundaries are exactly the offsets that map faithfully between
 * normalized and original text.
 */
function normalizeWithMap(text: string): NormalizedText {
  interface Unit {
    orig: string;
    norm: string;
    origStart: number;
    origEnd: number;
  }
  const units: Unit[] = [];
  let offset = 0;
  for (const ch of text) {
    const origStart = offset;
    const origEnd = offset + ch.length;
    offset = origEnd;
    const norm = ch.normalize('NFD');
    const last = units[units.length - 1];
    if (!last) {
      units.push({ orig: ch, norm, origStart, origEnd });
      continue;
    }
    if ((last.orig + ch).normalize('NFD') === last.norm + norm) {
      units.push({ orig: ch, norm, origStart, origEnd });
      continue;
    }
    let suffixOrig = last.orig + ch;
    let suffixNorm = suffixOrig.normalize('NFD');
    let suffixStart = last.origStart;
    units.pop();
    const processedNorm = text.slice(0, origEnd).normalize('NFD');
    while (
      units.length > 0 &&
      units.map((unit) => unit.norm).join('') + suffixNorm !== processedNorm
    ) {
      const expanded = units.pop();
      if (!expanded) break;
      suffixOrig = expanded.orig + suffixOrig;
      suffixNorm = suffixOrig.normalize('NFD');
      suffixStart = expanded.origStart;
    }
    units.push({ orig: suffixOrig, norm: suffixNorm, origStart: suffixStart, origEnd });
  }
  const normalized = units.map((unit) => unit.norm).join('');
  if (normalized === text) {
    return {
      normalized,
      indexMap: Array.from({ length: normalized.length + 1 }, (_, index) => index),
    };
  }
  const indexMap = new Array<number>(normalized.length + 1).fill(-1);
  let normOffset = 0;
  for (const unit of units) {
    indexMap[normOffset] = unit.origStart;
    normOffset += unit.norm.length;
  }
  indexMap[normalized.length] = text.length;
  return { normalized, indexMap };
}

/** All matches in a text, in order, as offsets into the original text. */
export function matchesIn(text: string, query: string, options: FindOptions): [number, number][] {
  const pattern = searchPattern(query, options);
  if (!pattern) return [];
  // Whole-word lookbehind/lookahead run on the NFD text, where combining
  // marks are \p{M} word characters; matches with a boundary inside a
  // normalization unit cannot be sliced from the original and are dropped.
  const { normalized, indexMap } = normalizeWithMap(text);
  const result: [number, number][] = [];
  for (const match of normalized.matchAll(pattern)) {
    if (match[0].length === 0) continue;
    const from = indexMap[match.index] ?? -1;
    const to = indexMap[match.index + match[0].length] ?? -1;
    if (from < 0 || to <= from) continue;
    result.push([from, to]);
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
  // Rebuilt from the mapped matches on the original text (rather than
  // String.replace) so non-matching regions keep their original bytes and
  // `$&`, `$1` … in the replacement stay literal.
  const spans = matchesIn(text, query, options);
  if (spans.length === 0) return { text, count: 0 };
  let result = '';
  let cursor = 0;
  for (const [from, to] of spans) {
    result += text.slice(cursor, from) + replacement;
    cursor = to;
  }
  result += text.slice(cursor);
  return { text: result, count: spans.length };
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
