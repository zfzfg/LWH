import { defaultBarsPerLine, sectionKindLabel } from './section-types';
import { barIndexAtSec as gridBarIndexAtSec, nearestBarIndex } from '@/lib/grid/grid-math';
import { barStartSec, type Grid, type Section, type SectionKind } from '@/lib/project/types';

/**
 * Pure section operations (plan S06, D10). Every operation receives the
 * current sections and returns a new array that still forms a gapless bar
 * partition starting at bar 0; the caller records history (structure-actions).
 * Lyrics/timing travel with their section; operations that shrink a section
 * keep its text with the first piece.
 */

let fallbackIdCounter = 0;

/** Creates a fresh section id (UUID when available). */
export function newSectionId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `section-${String(Date.now())}-${String(fallbackIdCounter)}`;
}

/** Recomputes gapless `startBar` values from the lengths, in order. */
export function renumberSections(sections: readonly Section[]): Section[] {
  let startBar = 0;
  return sections.map((section) => {
    const barCount = Math.max(1, Math.round(section.barCount));
    const renumbered = { ...section, startBar, barCount };
    startBar += barCount;
    return renumbered;
  });
}

/**
 * Validates the partition invariant (D10): gapless from bar 0, every section
 * at least one bar, and — when `totalBars` is given — ending exactly there.
 */
export function isValidPartition(sections: readonly Section[], totalBars?: number): boolean {
  if (sections.length === 0) return totalBars === undefined || totalBars === 0;
  let expected = 0;
  for (const section of sections) {
    if (section.startBar !== expected || section.barCount < 1) return false;
    expected += section.barCount;
  }
  return totalBars === undefined || expected === totalBars;
}

/**
 * Default display name for a section kind at a given 1-based occurrence:
 * verses are always numbered („Strophe 1“), other kinds only from the second
 * occurrence („Hook“, „Hook 2“) (plan S06 automatic names).
 */
export function defaultSectionName(kind: SectionKind, occurrence: number): string {
  const base = sectionKindLabel(kind);
  if (kind === 'verse') return `${base} ${String(occurrence)}`;
  return occurrence > 1 ? `${base} ${String(occurrence)}` : base;
}

/** Total bars covered by a partition. */
export function totalBarsOf(sections: readonly Section[]): number {
  return sections.reduce((sum, s) => sum + s.barCount, 0);
}

/** Section containing the 0-based bar, if any. */
export function sectionAtBar(sections: readonly Section[], bar: number): Section | undefined {
  return sections.find((s) => bar >= s.startBar && bar < s.startBar + s.barCount);
}

/** Bar index (0-based) containing `sec` under `grid` (negative in pre-roll). */
export function barIndexAtSec(grid: Grid, sec: number): number {
  return gridBarIndexAtSec(grid, sec);
}

/** Empty section shell for a bar span. */
export function makeEmptySection(
  kind: SectionKind,
  startBar: number,
  barCount: number,
  name: string,
): Section {
  return {
    id: newSectionId(),
    kind,
    name,
    startBar,
    barCount: Math.max(1, barCount),
    barsPerLine: defaultBarsPerLine(kind),
    lyrics: '',
    timing: [],
  };
}

/**
 * Splits the section containing `atBar` into two pieces at that bar.
 * The first piece keeps kind, name, lyrics and timing; the second keeps the
 * kind and gets the default name for a follow-up occurrence. Returns `null`
 * when `atBar` is not strictly inside a section.
 */
export function splitSectionAtBar(
  sections: readonly Section[],
  atBar: number,
  makeSecondName: (kind: SectionKind, sectionsAfterSplit: readonly Section[]) => string,
): Section[] | null {
  const index = sections.findIndex((s) => atBar > s.startBar && atBar < s.startBar + s.barCount);
  if (index < 0) return null;
  const target = sections.find((_, i) => i === index);
  if (!target) return null;
  const firstLength = atBar - target.startBar;
  const first: Section = { ...target, barCount: firstLength };
  const second: Section = {
    ...target,
    id: newSectionId(),
    startBar: atBar,
    barCount: target.barCount - firstLength,
    lyrics: '',
    timing: [],
    name: '',
  };
  const combined = [...sections.slice(0, index), first, second, ...sections.slice(index + 1)];
  second.name = makeSecondName(second.kind, combined);
  return renumberSections(combined);
}

/**
 * Merges a section with the following one. The merged section keeps the
 * first section's kind, name and lyrics; the following section's lyrics (if
 * any) are appended after its lines — together with their timing overrides,
 * re-indexed — so nothing is lost silently.
 */
export function mergeSectionWithNext(
  sections: readonly Section[],
  sectionId: string,
): Section[] | null {
  const index = sections.findIndex((s) => s.id === sectionId);
  if (index < 0 || index + 1 >= sections.length) return null;
  const first = sections.find((_, i) => i === index);
  const next = sections.find((_, i) => i === index + 1);
  if (!first || !next) return null;
  const mergedLyrics = [first.lyrics, next.lyrics].filter((t) => t.length > 0).join('\n');
  // Timing overrides of the following section move with its lines (S06c):
  // they now start after the first section's lines.
  const lineOffset = first.lyrics.length > 0 ? first.lyrics.split('\n').length : 0;
  const merged: Section = {
    ...first,
    barCount: first.barCount + next.barCount,
    lyrics: mergedLyrics,
    timing: [
      ...first.timing.map((t) => ({ ...t })),
      ...next.timing.map((t) => ({ ...t, line: t.line + lineOffset })),
    ],
  };
  return renumberSections([...sections.slice(0, index), merged, ...sections.slice(index + 2)]);
}

/**
 * Deletes a section. Its bars are absorbed by the previous section (or by
 * the next one when the first section goes) so the partition stays gapless
 * over the same total span. Returns the removed section for orphaning.
 */
export function deleteSection(
  sections: readonly Section[],
  sectionId: string,
): { sections: Section[]; removed: Section } | null {
  const index = sections.findIndex((s) => s.id === sectionId);
  if (index < 0 || sections.length === 0) return null;
  const removed = sections.find((_, i) => i === index);
  if (!removed) return null;
  if (sections.length === 1) {
    // Deleting the only section leaves an empty partition; the caller keeps
    // the total bar count in the history snapshot.
    return { sections: [], removed };
  }
  const rest = sections.filter((_, i) => i !== index).map((s) => ({ ...s }));
  if (index === 0) {
    const absorber = rest[0] as Section;
    absorber.barCount += removed.barCount;
  } else {
    const absorber = rest[index - 1] as Section;
    absorber.barCount += removed.barCount;
  }
  return { sections: renumberSections(rest), removed };
}

/**
 * Inserts a new empty section directly after `sectionId`, taking the second
 * half of that section's bars (the kept first half stays with the original
 * section and its lyrics). Returns `null` for one-bar sections.
 */
export function insertSectionAfter(
  sections: readonly Section[],
  sectionId: string,
  kind: SectionKind,
  makeName: (kind: SectionKind, sectionsAfterInsert: readonly Section[]) => string,
): Section[] | null {
  const index = sections.findIndex((s) => s.id === sectionId);
  if (index < 0) return null;
  const target = sections.find((_, i) => i === index);
  if (!target || target.barCount < 2) return null;
  const firstLength = Math.max(1, Math.floor(target.barCount / 2));
  const first: Section = { ...target, barCount: firstLength };
  const inserted: Section = {
    ...makeEmptySection(kind, target.startBar + firstLength, target.barCount - firstLength, ''),
  };
  const combined = [...sections.slice(0, index), first, inserted, ...sections.slice(index + 1)];
  inserted.name = makeName(kind, combined);
  return renumberSections(combined);
}

/**
 * Moves the boundary after the section at `boundaryIndex` to `newBar`
 * (0-based bar index where the following section starts), keeping both
 * neighbours at least one bar long. Returns `null` when the boundary would
 * not move.
 */
export function moveBoundary(
  sections: readonly Section[],
  boundaryIndex: number,
  newBar: number,
): Section[] | null {
  const left = sections[boundaryIndex];
  const right = sections[boundaryIndex + 1];
  if (!left || !right) return null;
  const minBar = left.startBar + 1;
  const maxBar = right.startBar + right.barCount - 1;
  const clamped = Math.max(minBar, Math.min(maxBar, Math.round(newBar)));
  // Unchanged (e.g. arrow key at the clamp limit): no edit, no history entry.
  if (clamped === right.startBar) return null;
  const nextLeft = { ...left, barCount: clamped - left.startBar };
  const nextRight = { ...right, barCount: right.startBar + right.barCount - clamped };
  return renumberSections([
    ...sections.slice(0, boundaryIndex),
    nextLeft,
    nextRight,
    ...sections.slice(boundaryIndex + 2),
  ]);
}

/** Renames a section (trimmed, non-empty). Returns `null` when unchanged/invalid. */
export function renameSection(
  sections: readonly Section[],
  sectionId: string,
  name: string,
): Section[] | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return null;
  const target = sections.find((s) => s.id === sectionId);
  if (!target || target.name === trimmed) return null;
  return sections.map((s) => (s.id === sectionId ? { ...s, name: trimmed } : { ...s }));
}

/** Changes a section's kind (name handling is the caller's choice). */
export function changeSectionKind(
  sections: readonly Section[],
  sectionId: string,
  kind: SectionKind,
): Section[] | null {
  const target = sections.find((s) => s.id === sectionId);
  if (!target || target.kind === kind) return null;
  return sections.map((s) => (s.id === sectionId ? { ...s, kind } : { ...s }));
}

/**
 * Re-anchors sections in time after a grid change (S06c): every section
 * boundary keeps its position in the audio and snaps to the nearest bar line
 * of `toGrid`; the partition then ends at `totalBars` (D10). Without this, a
 * tempo/meter/offset edit made the bar-based sections slide against the
 * music and the partition could end before or far after the audio.
 * Sections squeezed out at the end are returned in `removed` (the caller
 * orphans their lyrics). Returns `null` when nothing changes.
 */
export function requantizeSections(
  sections: readonly Section[],
  fromGrid: Grid,
  toGrid: Grid,
  totalBars: number,
): { sections: Section[]; removed: Section[] } | null {
  if (sections.length === 0) return null;
  const total = Math.max(1, Math.round(totalBars));
  const kept: Section[] = [];
  const removed: Section[] = [];
  let previousStart = -1;
  for (const [index, section] of sections.entries()) {
    const start =
      index === 0
        ? 0
        : Math.max(
            previousStart + 1,
            nearestBarIndex(toGrid, barStartSec(fromGrid, section.startBar)),
          );
    if (start >= total) {
      removed.push(section);
      continue;
    }
    kept.push({ ...section, startBar: start });
    previousStart = start;
  }
  const next = kept.map((section, i) => ({
    ...section,
    barCount: (kept[i + 1]?.startBar ?? total) - section.startBar,
  }));
  const spans = (list: readonly Section[]) =>
    list.map((s) => `${String(s.startBar)}+${String(s.barCount)}`).join(',');
  const unchanged = removed.length === 0 && spans(next) === spans(sections);
  return unchanged ? null : { sections: next, removed };
}
