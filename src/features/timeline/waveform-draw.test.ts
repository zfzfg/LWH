import { describe, expect, it } from 'vitest';
import type { Grid } from '@/lib/project/types';
import { barLabelStride, computeGridLines } from './waveform-draw';

const grid: Grid = {
  bpm: 120, // 2 s bars
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.5,
  source: 'analysis',
  locked: false,
  tempoSegments: [],
};

describe('ruler/grid thinning (S06c)', () => {
  it('picks the smallest power-of-two bar stride with readable spacing', () => {
    expect(barLabelStride(40)).toBe(1);
    expect(barLabelStride(34)).toBe(1);
    expect(barLabelStride(28)).toBe(2);
    expect(barLabelStride(20)).toBe(2);
    // A whole 3-minute song on ~1200 px: ~13 px per bar → every 4th bar („1 5 9“).
    expect(barLabelStride(13)).toBe(4);
    expect(barLabelStride(2)).toBe(32);
    expect(barLabelStride(0.1)).toBe(128);
  });

  it('reports the bar index of every visible bar line', () => {
    const lines = computeGridLines(grid, { viewStartSec: 0, visibleDurationSec: 10 }, 60);
    expect(lines?.bars).toHaveLength(lines?.barIndices.length ?? -1);
    // Bars start at 0.5, 2.5, 4.5 … → indices 0, 1, 2 … (pre-roll bar -1 at -1.5 s is cut).
    expect(lines?.barIndices.slice(0, 3)).toEqual([0, 1, 2]);
    expect(lines?.bars[0]).toBeCloseTo(0.5, 9);
  });
});
