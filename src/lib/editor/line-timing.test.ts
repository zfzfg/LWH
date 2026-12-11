import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Grid, Section } from '@/lib/project/types';
import { barStartSec } from '@/lib/project/types';
import {
  activeLineAt,
  barPositionAt,
  barPositionSec,
  lineStartSec,
  occupiedLineCount,
  sectionCoverage,
  sectionLineSlots,
} from './line-timing';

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
  lyrics: string,
  barsPerLine: Section['barsPerLine'] = 1,
  extra: Partial<Section> = {},
): Section => ({
  id: 's1',
  kind: 'verse',
  name: 'Strophe 1',
  startBar: 8,
  barCount: 4,
  barsPerLine,
  lyrics,
  timing: [],
  ...extra,
});

describe('sectionLineSlots', () => {
  it('labels one line per bar, rest bars and overflow (D13)', () => {
    const slots = sectionLineSlots(section('a\nb\n\nc\nd\ne'));
    expect(slots.map((s) => s.label)).toEqual(['9', '10', '11', '12', '13', '14']);
    expect(slots.map((s) => s.rest)).toEqual([false, false, true, false, false, false]);
    expect(slots.map((s) => s.overflowBars)).toEqual([0, 0, 0, 0, 1, 2]);
  });

  it('labels half and double bars per line', () => {
    expect(sectionLineSlots(section('a\nb\nc\nd', 0.5)).map((s) => s.label)).toEqual([
      '9',
      '9½',
      '10',
      '10½',
    ]);
    const doubles = sectionLineSlots(section('a\nb\nc', 2));
    expect(doubles.map((s) => s.label)).toEqual(['9–10', '11–12', '13–14']);
    expect(doubles.map((s) => s.overflowBars)).toEqual([0, 0, 1]);
  });

  it('treats a completely empty section as one non-rest line', () => {
    const slots = sectionLineSlots(section(''));
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ label: '9', rest: false, overflowBars: 0 });
    expect(occupiedLineCount('')).toBe(0);
  });

  it('property: overflow starts exactly at the section end for every mode', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<Section['barsPerLine']>(0.5, 1, 2),
        fc.integer({ min: 1, max: 32 }),
        fc.integer({ min: 1, max: 80 }),
        (barsPerLine, barCount, lines) => {
          const s = section(Array.from({ length: lines }, () => 'x').join('\n'), barsPerLine, {
            barCount,
          });
          for (const slot of sectionLineSlots(s)) {
            const relative = slot.index * barsPerLine;
            expect(slot.overflowBars > 0).toBe(relative >= barCount);
            expect(slot.startBar).toBeCloseTo(s.startBar + relative);
            expect(Number.parseInt(slot.label, 10)).toBe(Math.floor(slot.startBar) + 1);
          }
        },
      ),
    );
  });
});

describe('sectionCoverage', () => {
  it('reports free bars and overflow', () => {
    expect(sectionCoverage(section(''), '')).toEqual({ usedBars: 0, freeBars: 4, overflowBars: 0 });
    expect(sectionCoverage(section('', 1), 'a\n\nb')).toMatchObject({ freeBars: 1 });
    expect(sectionCoverage(section('', 2), 'a\nb\nc')).toMatchObject({ overflowBars: 2 });
    expect(sectionCoverage(section('', 0.5), 'a\nb\nc')).toMatchObject({ freeBars: 2.5 });
  });
});

describe('line times', () => {
  it('places lines on bars and half bars under a tempo map', () => {
    const s = section('a\nb\nc\nd', 0.5, { startBar: 3, barCount: 2 });
    expect(lineStartSec(mapGrid, s, 0)).toBeCloseTo(6.5);
    expect(lineStartSec(mapGrid, s, 1)).toBeCloseTo(7.5);
    // Bar 4 is the first 90-BPM bar (8,5 s, 2,667 s long).
    expect(lineStartSec(mapGrid, s, 2)).toBeCloseTo(8.5);
    expect(lineStartSec(mapGrid, s, 3)).toBeCloseTo(8.5 + 4 / 3);
  });

  it('uses timing overrides when present', () => {
    const s = section('a\nb', 1, { timing: [{ line: 1, startSec: 20.1 }] });
    expect(lineStartSec(constantGrid, s, 1)).toBe(20.1);
  });

  it('property: line starts are monotonic and round-trip through bar positions', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(constantGrid, mapGrid),
        fc.constantFrom<Section['barsPerLine']>(0.5, 1, 2),
        fc.integer({ min: 0, max: 12 }),
        (grid, barsPerLine, startBar) => {
          const s = section('a\nb\nc\nd\ne\nf', barsPerLine, { startBar, barCount: 6 });
          let previous = -Infinity;
          for (let i = 0; i < 6; i++) {
            const t = lineStartSec(grid, s, i);
            expect(t).toBeGreaterThan(previous);
            previous = t;
            expect(barPositionAt(grid, t)).toBeCloseTo(startBar + i * barsPerLine, 6);
          }
        },
      ),
    );
  });

  it('maps exact bar starts to their bar position (floating-point lines)', () => {
    const cases: { bpm: number; firstDownbeatSec: number; bar: number }[] = [
      { bpm: 30, firstDownbeatSec: 0.37, bar: 2 },
      { bpm: 33, firstDownbeatSec: 0, bar: 333 },
      { bpm: 33, firstDownbeatSec: 0, bar: 1000 },
    ];
    for (const c of cases) {
      const odd: Grid = { ...constantGrid, beatsPerBar: 2, ...c };
      expect(barPositionAt(odd, barStartSec(odd, c.bar))).toBe(c.bar);
      expect(barPositionAt(odd, barPositionSec(odd, c.bar + 0.5))).toBeCloseTo(c.bar + 0.5, 9);
    }
  });

  it('saturates barPositionSec on non-finite bars (Rust parity)', () => {
    // Rust timing.rs: ±Inf cast to i64::MAX/MIN, the zero span at the
    // saturated bar returns its start; NaN casts to 0 there but then
    // propagates through the fraction — TS returns bar 0's start instead.
    expect(barPositionSec(constantGrid, Number.POSITIVE_INFINITY)).toBe(
      barStartSec(constantGrid, 2 ** 63),
    );
    expect(barPositionSec(constantGrid, Number.NEGATIVE_INFINITY)).toBe(
      barStartSec(constantGrid, -(2 ** 63)),
    );
    expect(barPositionSec(constantGrid, Number.NaN)).toBe(barStartSec(constantGrid, 0));
  });

  it('saturates barPositionAt on non-finite sec (Rust parity)', () => {
    // Rust timing.rs: ±Inf saturate to i64::MAX/MIN as f64; NaN sec still
    // propagates NaN there — TS returns the first segment's start bar.
    expect(barPositionAt(constantGrid, Number.POSITIVE_INFINITY)).toBe(2 ** 63);
    expect(barPositionAt(constantGrid, Number.NEGATIVE_INFINITY)).toBe(-(2 ** 63));
    expect(barPositionAt(constantGrid, Number.NaN)).toBe(0);
  });

  it('barPositionSec interpolates within a bar', () => {
    expect(barPositionSec(constantGrid, 2.5)).toBeCloseTo(
      (barStartSec(constantGrid, 2) + barStartSec(constantGrid, 3)) / 2,
    );
  });
});

describe('activeLineAt', () => {
  const project = {
    grid: constantGrid,
    sections: [
      { ...section(''), id: 'intro', startBar: 0, barCount: 2 },
      { ...section('a\n\nb', 1), id: 'verse', startBar: 2, barCount: 4 },
      { ...section('x\ny', 0.5), id: 'hook', startBar: 6, barCount: 2 },
    ],
  };

  it('finds the playing line, rest bars included', () => {
    expect(activeLineAt(project, 0.2)).toBeNull(); // pre-roll
    expect(activeLineAt(project, 1)).toBeNull(); // empty intro
    expect(activeLineAt(project, barStartSec(constantGrid, 2) + 0.1)).toEqual({
      sectionId: 'verse',
      line: 0,
    });
    expect(activeLineAt(project, barStartSec(constantGrid, 3) + 0.1)).toEqual({
      sectionId: 'verse',
      line: 1,
    });
    // Bar 6 is past the verse lyrics (3 lines for 4 bars).
    expect(activeLineAt(project, barStartSec(constantGrid, 5) + 0.1)).toBeNull();
    // Half bars in the hook.
    expect(activeLineAt(project, barStartSec(constantGrid, 6) + 1.1)).toEqual({
      sectionId: 'hook',
      line: 1,
    });
  });

  it('respects overrides', () => {
    const withOverride = {
      grid: constantGrid,
      sections: [
        {
          ...section('a\nb', 1),
          startBar: 0,
          barCount: 4,
          timing: [{ line: 1, startSec: 1.0 }],
        },
      ],
    };
    expect(activeLineAt(withOverride, 1.2)).toEqual({ sectionId: 's1', line: 1 });
  });
});
