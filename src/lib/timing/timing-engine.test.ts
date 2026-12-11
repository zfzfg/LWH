import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { barStartSec, type Grid, type Section } from '@/lib/project/types';
import {
  activeLineIndex,
  buildTimingMap,
  clampIntoSection,
  lineIndexAtOrBefore,
  nudgedLineStart,
  sectionTimedLines,
  timingMapFor,
  withLineOverride,
  wordProgress,
  wordTimings,
} from './timing-engine';

const constantGrid: Grid = {
  bpm: 120,
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.5,
  source: 'analysis',
  locked: false,
  tempoSegments: [],
};

// 4 bars at 120 BPM (2 s each), then 90 BPM (≈2,667 s per bar).
const mapGrid: Grid = {
  ...constantGrid,
  tempoSegments: [
    { startBar: 0, bpm: 120, startSec: 0.5 },
    { startBar: 4, bpm: 90, startSec: 8.5 },
  ],
};

const section = (
  id: string,
  startBar: number,
  barCount: number,
  lyrics: string,
  extra: Partial<Section> = {},
): Section => ({
  id,
  kind: 'verse',
  name: id,
  startBar,
  barCount,
  barsPerLine: 1,
  lyrics,
  timing: [],
  ...extra,
});

describe('sectionTimedLines', () => {
  it('times one line per bar, keeps rest bars and drops overflow lines', () => {
    const lines = sectionTimedLines(constantGrid, section('v', 2, 3, 'a\n\nb\nc'));
    expect(lines.map((l) => l.text)).toEqual(['a', '', 'b']);
    expect(lines.map((l) => l.rest)).toEqual([false, true, false]);
    expect(lines.map((l) => l.startSec)).toEqual([4.5, 6.5, 8.5]);
    expect(lines.map((l) => l.endSec)).toEqual([6.5, 8.5, 10.5]);
  });

  it('ends the last line after its bars, not at the section end', () => {
    const [only] = sectionTimedLines(constantGrid, section('v', 0, 8, 'one line'));
    expect(only?.endSec).toBe(2.5);
  });

  it('follows tempo maps and half/double bars per line', () => {
    const half = sectionTimedLines(mapGrid, section('h', 3, 2, 'a\nb\nc\nd', { barsPerLine: 0.5 }));
    const starts = half.map((l) => l.startSec);
    [6.5, 7.5, 8.5, 8.5 + 8 / 6].forEach((v, k) => {
      expect(starts[k]).toBeCloseTo(v, 9);
    });
    const double = sectionTimedLines(mapGrid, section('d', 2, 4, 'a\nb', { barsPerLine: 2 }));
    expect(double.map((l) => l.startSec)).toEqual([4.5, barStartSec(mapGrid, 4)]);
    expect(double[1]?.endSec).toBeCloseTo(barStartSec(mapGrid, 6), 9);
  });

  it('applies overrides inside the section and keeps starts monotonic', () => {
    const lines = sectionTimedLines(
      constantGrid,
      section('v', 0, 4, 'a\nb\nc', {
        timing: [
          { line: 1, startSec: 5.2 },
          { line: 2, startSec: 99 },
        ],
      }),
    );
    expect(lines.map((l) => l.override)).toEqual([false, true, true]);
    expect(lines[1]?.startSec).toBe(5.2);
    // Clamped into the section (ends at 8.5).
    expect(lines[2]?.startSec).toBeCloseTo(8.499, 6);
    expect(lines[0]?.endSec).toBe(2.5);
  });

  it('times an overflow line only when an override puts it inside', () => {
    const lines = sectionTimedLines(
      constantGrid,
      section('v', 0, 2, 'a\nb\nc', { timing: [{ line: 2, startSec: 3.5 }] }),
    );
    expect(lines.map((l) => l.line)).toEqual([0, 1, 2]);
    // Line 1 (grid 2.5) is cut short by line 2's override at 3.5.
    expect(lines[1]?.endSec).toBe(3.5);
  });
});

describe('activeLineIndex', () => {
  const sections = [
    section('intro', 0, 2, ''),
    section('verse', 2, 4, 'a\nb\n\nc'),
    section('hook', 6, 2, 'x\ny\nz\nw', { barsPerLine: 0.5 }),
  ];
  const map = buildTimingMap(constantGrid, sections);

  it('finds the sung line by binary search at defined times', () => {
    const at = (sec: number) => map.lines[activeLineIndex(map, sec)]?.key ?? null;
    expect(at(0.2)).toBeNull(); // pre-roll
    expect(at(3)).toBeNull(); // intro without lyrics
    expect(at(4.5)).toBe('verse:0');
    expect(at(7)).toBe('verse:1');
    expect(at(9)).toBe('verse:2'); // rest bar
    expect(at(11)).toBe('verse:3');
    expect(at(12.6)).toBe('hook:0');
    expect(at(13.6)).toBe('hook:1');
    expect(at(16.4)).toBe('hook:3');
    expect(at(17)).toBeNull(); // after the lyrics
  });

  it('reports the last started line for lookahead', () => {
    expect(lineIndexAtOrBefore(map, 0)).toBe(-1);
    expect(lineIndexAtOrBefore(map, 99)).toBe(map.lines.length - 1);
  });

  it('is empty without a grid', () => {
    expect(buildTimingMap(null, sections).lines).toEqual([]);
  });

  it('is empty for non-finite or non-positive bpm, like Rust timing', () => {
    // Regression: `Infinity` passed the old `bpm > 0` guard and collapsed
    // every line onto the first downbeat; Rust requires finite bpm > 0
    // (`timing.rs` section_timed_lines / build_timing_map).
    for (const bpm of [Number.POSITIVE_INFINITY, Number.NaN, 0, -120]) {
      const broken: Grid = { ...constantGrid, bpm };
      expect(buildTimingMap(broken, sections).lines).toEqual([]);
      expect(sectionTimedLines(broken, section('v', 2, 4, 'a\nb'))).toEqual([]);
    }
  });

  it('caches per sections array and grid', () => {
    const project = { grid: constantGrid, sections };
    expect(timingMapFor(project)).toBe(timingMapFor(project));
    expect(timingMapFor({ grid: mapGrid, sections })).not.toBe(timingMapFor(project));
  });
});

describe('word timings', () => {
  it('splits a line by syllables and fills it exactly', () => {
    const words = wordTimings({ startSec: 10, endSec: 12 }, [
      { start: 0, end: 5, syllables: 1 },
      { start: 6, end: 12, syllables: 3 },
    ]);
    expect(words.map((w) => [w.startSec, w.endSec])).toEqual([
      [10, 10.5],
      [10.5, 12],
    ]);
    const w0 = words[0];
    const w1 = words[1];
    expect(w0).toBeDefined();
    expect(w1).toBeDefined();
    if (w0 && w1) {
      expect(wordProgress(w1, 11.25)).toBe(0.5);
      expect(wordProgress(w0, 9)).toBe(0);
      expect(wordProgress(w0, 13)).toBe(1);
    }
  });
});

describe('overrides', () => {
  it('clamps into the section and drops overrides that would run backwards', () => {
    const s = section('v', 0, 4, 'a\nb\nc\nd', {
      timing: [
        { line: 0, startSec: 1 },
        { line: 2, startSec: 4 },
        { line: 3, startSec: 7 },
      ],
    });
    expect(withLineOverride(constantGrid, s, 1, 5)).toEqual([
      { line: 0, startSec: 1 },
      { line: 1, startSec: 5 },
      { line: 3, startSec: 7 },
    ]);
    expect(withLineOverride(constantGrid, s, 1, -3)[0]).toEqual({ line: 1, startSec: 0.5 });
    expect(clampIntoSection(constantGrid, s, 100)).toBeCloseTo(8.499, 6);
  });

  it('nudges by sixteenth bars on the grid', () => {
    expect(nudgedLineStart(constantGrid, 2.5, 1)).toBeCloseTo(2.625, 9);
    expect(nudgedLineStart(mapGrid, 8.5, -1)).toBeCloseTo(8.375, 9);
    expect(nudgedLineStart(mapGrid, 8.5, 2)).toBeCloseTo(8.5 + 8 / 3 / 8, 9);
  });
});

describe('timing properties', () => {
  const lyricsArb = fc
    .array(fc.oneof(fc.constant(''), fc.constantFrom('la la', 'yeah', 'one two three')), {
      maxLength: 12,
    })
    .map((lines) => lines.join('\n'));
  const sectionsArb = fc
    .array(
      fc.record({
        bars: fc.integer({ min: 1, max: 8 }),
        bpl: fc.constantFrom<Section['barsPerLine']>(0.5, 1, 2),
        lyrics: lyricsArb,
        overrides: fc.array(
          fc.record({ line: fc.nat(12), offset: fc.double({ min: -3, max: 30, noNaN: true }) }),
          { maxLength: 4 },
        ),
      }),
      { minLength: 1, maxLength: 5 },
    )
    .map((specs) => {
      let bar = 0;
      return specs.map((spec, i) => {
        const startBar = bar;
        bar += spec.bars;
        const startSec = barStartSec(mapGrid, startBar);
        return section(`s${String(i)}`, startBar, spec.bars, spec.lyrics, {
          barsPerLine: spec.bpl,
          timing: spec.overrides.map((o) => ({ line: o.line, startSec: startSec + o.offset })),
        });
      });
    });

  it('keeps times monotonic, inside their sections and without overlaps', () => {
    fc.assert(
      fc.property(sectionsArb, fc.constantFrom(constantGrid, mapGrid), (sections, grid) => {
        const map = buildTimingMap(grid, sections);
        map.lines.forEach((line, i) => {
          const s = sections[line.sectionIndex];
          expect(s).toBeDefined();
          if (!s) return;
          expect(line.endSec).toBeGreaterThanOrEqual(line.startSec);
          expect(line.startSec).toBeGreaterThanOrEqual(barStartSec(grid, s.startBar) - 1e-9);
          expect(line.endSec).toBeLessThanOrEqual(
            barStartSec(grid, s.startBar + s.barCount) + 1e-9,
          );
          const next = map.lines[i + 1];
          if (next) expect(next.startSec).toBeGreaterThanOrEqual(line.endSec - 1e-9);
        });
      }),
    );
  });

  it('respects overrides that keep the order', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 1.9, noNaN: true }), (offset) => {
        const s = section('v', 2, 4, 'a\nb\nc', { timing: [{ line: 1, startSec: 6.5 + offset }] });
        const lines = sectionTimedLines(constantGrid, s);
        expect(lines[1]?.startSec).toBeCloseTo(6.5 + offset, 9);
        expect(lines[0]?.endSec).toBeLessThanOrEqual(6.5 + offset + 1e-9);
      }),
    );
  });

  it('word timings sum to the line duration', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 100, noNaN: true }),
        fc.double({ min: 0, max: 8, noNaN: true }),
        fc.array(fc.nat(6), { minLength: 1, maxLength: 10 }),
        (start, duration, syllables) => {
          const words = wordTimings(
            { startSec: start, endSec: start + duration },
            syllables.map((n, i) => ({ start: i * 2, end: i * 2 + 1, syllables: n })),
          );
          const total = words.reduce((sum, w) => sum + (w.endSec - w.startSec), 0);
          expect(total).toBeCloseTo(duration, 6);
          expect(words[0]?.startSec).toBe(start);
          expect(words[words.length - 1]?.endSec).toBe(start + duration);
          words.forEach((w, i) => {
            const prev = words[i - 1];
            if (i > 0 && prev) expect(w.startSec).toBeCloseTo(prev.endSec, 9);
          });
        },
      ),
    );
  });
});
