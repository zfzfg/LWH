import { describe, expect, it } from 'vitest';
import type { Grid, Section } from '@/lib/project/types';
import {
  barIndexAtSec,
  changeSectionKind,
  deleteSection,
  insertSectionAfter,
  isValidPartition,
  makeEmptySection,
  mergeSectionWithNext,
  moveBoundary,
  renameSection,
  requantizeSections,
  splitSectionAtBar,
  totalBarsOf,
} from './section-ops';

function fixture(): Section[] {
  return [
    makeEmptySection('intro', 0, 4, 'Intro'),
    { ...makeEmptySection('verse', 4, 16, 'Strophe 1'), lyrics: 'Zeile eins\nZeile zwei' },
    makeEmptySection('hook', 20, 8, 'Hook'),
    { ...makeEmptySection('outro', 28, 4, 'Outro'), lyrics: 'Letzte Zeile' },
  ];
}

const nameFor = (kind: Section['kind']) => kind;

function sectionAt(list: readonly Section[], index: number): Section {
  const section = list[index];
  if (!section) throw new Error(`no section at ${String(index)}`);
  return section;
}

describe('section operations keep the partition invariant (D10)', () => {
  it('fixture is a gapless partition', () => {
    expect(isValidPartition(fixture(), 32)).toBe(true);
  });

  it('split keeps lyrics with the first piece and stays gapless', () => {
    const split = splitSectionAtBar(fixture(), 12, nameFor);
    expect(split).not.toBeNull();
    expect(isValidPartition(split ?? [], 32)).toBe(true);
    expect(split?.[1]?.lyrics).toContain('Zeile eins');
    expect(split?.[2]?.lyrics).toBe('');
    expect(split?.[2]?.startBar).toBe(12);
    // Not strictly inside → no split.
    expect(splitSectionAtBar(fixture(), 4, nameFor)).toBeNull();
    expect(splitSectionAtBar(fixture(), 32, nameFor)).toBeNull();
    expect(splitSectionAtBar(fixture(), 0, nameFor)).toBeNull();
  });

  it('merge folds bars and lyrics together', () => {
    const sections = fixture();
    const merged = mergeSectionWithNext(sections, sectionAt(sections, 1).id);
    expect(isValidPartition(merged ?? [], 32)).toBe(true);
    expect(merged?.[1]?.barCount).toBe(24);
    expect(merged?.[1]?.lyrics).toContain('Zeile eins');
    expect(mergeSectionWithNext(sections, sectionAt(sections, 3).id)).toBeNull();
  });

  it('merge keeps timing overrides of the following section on their lines (S06c)', () => {
    const sections = fixture().map((s, i) =>
      i === 2
        ? { ...s, lyrics: 'Hook eins\nHook zwei', timing: [{ line: 1, startSec: 61.5 }] }
        : i === 1
          ? { ...s, timing: [{ line: 0, startSec: 12 }] }
          : s,
    );
    const merged = mergeSectionWithNext(sections, sectionAt(sections, 1).id);
    const verse = sectionAt(merged ?? [], 1);
    expect(verse.lyrics.split('\n')[3]).toBe('Hook zwei');
    expect(verse.timing).toEqual([
      { line: 0, startSec: 12 },
      { line: 3, startSec: 61.5 },
    ]);
  });

  it('delete absorbs bars into the neighbour and renumbers', () => {
    const sections = fixture();
    const hook = sectionAt(sections, 2);
    const result = deleteSection(sections, hook.id);
    expect(result).not.toBeNull();
    expect(isValidPartition(result?.sections ?? [], 32)).toBe(true);
    expect(result?.removed.id).toBe(hook.id);
    // First section deletion: the next absorbs from bar 0.
    const fresh = fixture();
    const first = deleteSection(fresh, sectionAt(fresh, 0).id);
    expect(first?.sections[0]?.startBar).toBe(0);
    expect(isValidPartition(first?.sections ?? [], 32)).toBe(true);
  });

  it('insert after takes the second half and stays gapless', () => {
    const sections = fixture();
    const verse = sectionAt(sections, 1);
    const inserted = insertSectionAfter(sections, verse.id, 'preChorus', nameFor);
    expect(isValidPartition(inserted ?? [], 32)).toBe(true);
    expect(inserted?.[2]?.kind).toBe('preChorus');
    expect(inserted?.[2]?.barCount).toBe(8);
    expect(
      insertSectionAfter(sections, sectionAt(sections, 0).id, 'verse', nameFor),
    ).not.toBeNull();
  });

  it('moveBoundary clamps to ≥1 bar per neighbour', () => {
    const moved = moveBoundary(fixture(), 1, 100);
    expect(isValidPartition(moved ?? [], 32)).toBe(true);
    expect(moved?.[2]?.barCount).toBe(1);
    const movedLow = moveBoundary(fixture(), 1, -5);
    expect(movedLow?.[1]?.barCount).toBe(1);
    expect(moveBoundary(fixture(), 99, 10)).toBeNull();
  });

  it('moveBoundary returns null when the boundary does not move (S06c)', () => {
    const sections = fixture();
    const right = sectionAt(sections, 2);
    expect(moveBoundary(sections, 1, right.startBar)).toBeNull();
    // At the clamp limit a further step changes nothing either.
    const atMin = moveBoundary(sections, 1, -5) ?? [];
    expect(moveBoundary(atMin, 1, sectionAt(atMin, 1).startBar)).toBeNull();
  });

  it('rename and kind change', () => {
    const sections = fixture();
    const id = sectionAt(sections, 1).id;
    expect(renameSection(sections, id, '  Neuer Name ')?.[1]?.name).toBe('Neuer Name');
    expect(renameSection(sections, id, '   ')).toBeNull();
    expect(renameSection(sections, id, 'Strophe 1')).toBeNull();
    expect(changeSectionKind(sections, id, 'bridge')?.[1]?.kind).toBe('bridge');
    expect(changeSectionKind(sections, id, 'verse')).toBeNull();
  });

  it('property: random operation sequences always keep a valid partition', () => {
    // Deterministic PRNG so failures reproduce.
    let seed = 123456789;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let sections = fixture();
    for (let step = 0; step < 300; step++) {
      const total = totalBarsOf(sections);
      const pick = sectionAt(sections, Math.floor(rand() * sections.length));
      const op = Math.floor(rand() * 6);
      let next: Section[] | null = null;
      if (op === 0) {
        next = splitSectionAtBar(sections, Math.floor(rand() * (total + 1)), nameFor);
      } else if (op === 1) {
        next = mergeSectionWithNext(sections, pick.id);
      } else if (op === 2) {
        const deleted = deleteSection(sections, pick.id);
        next = deleted && deleted.sections.length > 0 ? deleted.sections : null;
      } else if (op === 3) {
        next = insertSectionAfter(sections, pick.id, 'verse', nameFor);
      } else if (op === 4) {
        next = moveBoundary(
          sections,
          Math.floor(rand() * sections.length),
          Math.floor(rand() * (total + 1)),
        );
      } else {
        next = changeSectionKind(sections, pick.id, 'bridge');
      }
      if (next) {
        expect(
          isValidPartition(next, sections.length === 1 && op === 2 ? total : total),
          `step ${step} op ${op}`,
        ).toBe(true);
        sections = next;
      } else {
        expect(isValidPartition(sections, total), `step ${step} unchanged`).toBe(true);
      }
    }
  });
});

describe('barIndexAtSec', () => {
  it('maps seconds to 0-based bars including pre-roll', () => {
    const grid = {
      bpm: 120,
      beatsPerBar: 4,
      beatUnit: 4 as const,
      firstDownbeatSec: 0.4,
      source: 'analysis' as const,
      locked: false,
      tempoSegments: [],
    };
    expect(barIndexAtSec(grid, 0.4)).toBe(0);
    expect(barIndexAtSec(grid, 0.4 + 2.5 * 2)).toBe(2);
    expect(barIndexAtSec(grid, 0.1)).toBe(-1);
    // S06b: after bar 2 (at 4.4 s) the tempo halves to 60 BPM (4 s bars).
    const segmented = {
      ...grid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.4 },
        { startBar: 2, bpm: 60, startSec: 4.4 },
      ],
    };
    expect(barIndexAtSec(segmented, 4.4)).toBe(2);
    expect(barIndexAtSec(segmented, 8.3)).toBe(2);
    expect(barIndexAtSec(segmented, 8.5)).toBe(3);
  });
});

describe('requantizeSections (S06c)', () => {
  const grid: Grid = {
    bpm: 120, // 2 s bars
    beatsPerBar: 4,
    beatUnit: 4,
    firstDownbeatSec: 0,
    source: 'analysis',
    locked: false,
    tempoSegments: [],
  };

  it('returns null when the grid timing does not change', () => {
    expect(requantizeSections(fixture(), grid, { ...grid, locked: true }, 32)).toBeNull();
  });

  it('snaps boundaries to the nearest new bar line and ends at totalBars', () => {
    // 4/4 → 3/4 at the same tempo: bars of 1.5 s; the verse starting at
    // 8 s (bar 4) lands on bar 5 (7.5 s) — nearest line —, the end follows.
    const result = requantizeSections(fixture(), grid, { ...grid, beatsPerBar: 3 }, 43);
    expect(result?.removed).toEqual([]);
    expect(result?.sections.map((s) => s.startBar)).toEqual([0, 5, 27, 37]);
    expect(isValidPartition(result?.sections ?? [], 43)).toBe(true);
    // Lyrics travel with their section.
    expect(result?.sections[1]?.lyrics).toContain('Zeile eins');
  });

  it('removes sections pushed past the end and keeps every section ≥ 1 bar', () => {
    // The hook started at bar 20 — the new end — and has no room left.
    const result = requantizeSections(fixture(), grid, grid, 20);
    expect(result?.sections.map((s) => s.name)).toEqual(['Intro', 'Strophe 1']);
    expect(result?.removed.map((s) => s.name)).toEqual(['Hook', 'Outro']);
    expect(isValidPartition(result?.sections ?? [], 20)).toBe(true);
  });
});
