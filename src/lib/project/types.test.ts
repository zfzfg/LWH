import { describe, expect, it } from 'vitest';
import { barIndexAtSec } from '@/lib/grid/grid-math';
import { barSeconds, barSecondsAt, barStartSec, type Grid } from './types';

const baseGrid: Grid = {
  bpm: 120,
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.5,
  source: 'manual',
  locked: false,
  tempoSegments: [],
};

describe('bar duration guards (mirror of Rust bar_duration_for_bpm)', () => {
  it('treats beatsPerBar 0 as 1 beat per bar', () => {
    const g: Grid = { ...baseGrid, beatsPerBar: 0 };
    expect(barSeconds(g)).toBeCloseTo(0.5, 9);
    expect(barSecondsAt(g, 0)).toBeCloseTo(0.5, 9);
    expect(barStartSec(g, 1)).toBeCloseTo(1.0, 9);
  });

  it('treats bpm 0 or NaN as the 1e-9 floor like Rust f64::max', () => {
    // Rust: beats.max(1) * 60 / bpm.max(1e-9), and f64::max ignores NaN.
    const expected = (4 * 60) / 1e-9;
    for (const bpm of [0, Number.NaN]) {
      expect(barSeconds({ ...baseGrid, bpm })).toBe(expected);
      const segmented: Grid = {
        ...baseGrid,
        tempoSegments: [{ startBar: 0, bpm, startSec: 0.5 }],
      };
      expect(barSecondsAt(segmented, 0)).toBe(expected);
      expect(Number.isFinite(barStartSec(segmented, 1))).toBe(true);
      expect(barStartSec(segmented, 1)).toBeCloseTo(0.5 + expected, 3);
    }
  });

  it('keeps valid grids unchanged', () => {
    expect(barSeconds(baseGrid)).toBeCloseTo(2, 9);
    expect(barSecondsAt(baseGrid, 3)).toBeCloseTo(2, 9);
    expect(barStartSec(baseGrid, 2)).toBeCloseTo(4.5, 9);
    expect(barStartSec(baseGrid, -1)).toBeCloseTo(-1.5, 9);
  });
});

describe('zero-length bars (BPM infinity)', () => {
  it('barIndexAtSec stays at the governing segment start bar', () => {
    // Only reachable with an infinite segment BPM (bar duration 0): the
    // position stays inside its segment instead of jumping to bar 0.
    const segmented: Grid = {
      ...baseGrid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: Number.POSITIVE_INFINITY, startSec: 8.5 },
      ],
    };
    expect(barIndexAtSec(segmented, 20)).toBe(4);
    expect(barIndexAtSec(segmented, 7.0)).toBe(3);
    const constant: Grid = { ...baseGrid, bpm: Number.POSITIVE_INFINITY };
    expect(barIndexAtSec(constant, 10)).toBe(0);
  });
});
