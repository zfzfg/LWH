import { describe, expect, it } from 'vitest';
import type { Grid } from './types';
import { validateGrid } from './validation';

const constantGrid: Grid = {
  bpm: 120,
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.5,
  source: 'manual',
  locked: false,
  tempoSegments: [],
};

// 4 bars at 120 BPM (2 s each) from 0.5 s, then 90 BPM from 8.5 s.
const segmentedGrid: Grid = {
  ...constantGrid,
  tempoSegments: [
    { startBar: 0, bpm: 120, startSec: 0.5 },
    { startBar: 4, bpm: 90, startSec: 8.5 },
  ],
};

describe('validateGrid (mirror of Rust validate_grid)', () => {
  it('accepts constant and monotonic segmented grids', () => {
    expect(validateGrid(constantGrid)).toBeNull();
    expect(validateGrid(segmentedGrid)).toBeNull();
  });

  it('accepts fitted segment phases that leave a gap or an overlap (S06c)', () => {
    // Segment 1 fitted late (gap) or early (overlap): startSec still grows.
    for (const nextStart of [9.1, 8.1]) {
      const g: Grid = {
        ...segmentedGrid,
        tempoSegments: [
          { startBar: 0, bpm: 120, startSec: 0.5 },
          { startBar: 4, bpm: 90, startSec: nextStart },
        ],
      };
      expect(validateGrid(g)).toBeNull();
    }
  });

  it('rejects segment start times that decrease in stored order', () => {
    // Pathological grid: Rust lookups follow stored order, TS sorts by
    // startBar, so a non-monotonic startSec makes both sides disagree.
    const g: Grid = {
      ...segmentedGrid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 8.5 },
        { startBar: 4, bpm: 90, startSec: 0.5 },
      ],
    };
    expect(validateGrid(g)).toBe('tempo segments must have strictly increasing startSec');
  });

  it('rejects equal consecutive segment start times', () => {
    const g: Grid = {
      ...segmentedGrid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: 90, startSec: 0.5 },
      ],
    };
    expect(validateGrid(g)).toBe('tempo segments must have strictly increasing startSec');
  });

  it('rejects non-increasing segment start bars', () => {
    const g: Grid = {
      ...segmentedGrid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 0, bpm: 90, startSec: 8.5 },
      ],
    };
    expect(validateGrid(g)).toBe('tempo segments must have strictly increasing startBar');
  });

  it('rejects a first segment that does not start at bar 0', () => {
    const g: Grid = {
      ...segmentedGrid,
      tempoSegments: [{ startBar: 1, bpm: 120, startSec: 0.5 }],
    };
    expect(validateGrid(g)).toBe('first tempo segment must start at bar 0');
  });

  it('rejects non-finite or non-positive segment values', () => {
    for (const bpm of [0, -90, Number.NaN, Number.POSITIVE_INFINITY]) {
      const g: Grid = {
        ...segmentedGrid,
        tempoSegments: [{ startBar: 0, bpm, startSec: 0.5 }],
      };
      expect(validateGrid(g)).toBe('tempo segment bpm must be finite and positive');
    }
    for (const startSec of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const g: Grid = {
        ...segmentedGrid,
        tempoSegments: [{ startBar: 0, bpm: 120, startSec }],
      };
      expect(validateGrid(g)).toBe('tempo segment startSec must be finite');
    }
  });

  it('rejects invalid top-level grid values like Rust', () => {
    for (const bpm of [0, -120, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(validateGrid({ ...constantGrid, bpm })).toBe('grid.bpm must be finite and positive');
    }
    expect(validateGrid({ ...constantGrid, beatsPerBar: 0 })).toBe(
      'grid.beatsPerBar must be at least 1',
    );
    expect(validateGrid({ ...constantGrid, beatUnit: 3 as Grid['beatUnit'] })).toBe(
      'grid.beatUnit must be 2, 4 or 8 (got 3)',
    );
    expect(validateGrid({ ...constantGrid, firstDownbeatSec: Number.POSITIVE_INFINITY })).toBe(
      'grid.firstDownbeatSec must be finite',
    );
  });
});
