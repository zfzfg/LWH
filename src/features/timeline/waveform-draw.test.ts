import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Grid } from '@/lib/project/types';
import {
  barLabelStride,
  computeGridLines,
  forcedColorsActive,
  resolveTimelineColors,
  type TimelineThemeColors,
} from './waveform-draw';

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

const tokenColors: TimelineThemeColors = {
  peakUnplayed: '#111111',
  rmsUnplayed: '#222222',
  peakPlayed: '#333333',
  rmsPlayed: '#444444',
  line: '#555555',
  text2: '#666666',
  monoFont: 'ui-monospace, monospace',
};

describe('timeline colours under Windows forced-colors mode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the token palette unchanged in normal mode', () => {
    expect(resolveTimelineColors(tokenColors, false)).toBe(tokenColors);
  });

  it('maps every role to a system colour in forced mode', () => {
    expect(resolveTimelineColors(tokenColors, true)).toEqual({
      peakUnplayed: 'GrayText',
      rmsUnplayed: 'CanvasText',
      peakPlayed: 'CanvasText',
      rmsPlayed: 'Highlight',
      line: 'GrayText',
      text2: 'CanvasText',
      monoFont: 'ui-monospace, monospace',
    });
  });

  it('detects forced-colors through the matchMedia query', () => {
    const queries: string[] = [];
    vi.stubGlobal('matchMedia', (query: string) => {
      queries.push(query);
      return { matches: query === '(forced-colors: active)' };
    });
    expect(forcedColorsActive()).toBe(true);
    expect(queries).toEqual(['(forced-colors: active)']);
  });

  it('reports inactive when the query does not match', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(forcedColorsActive()).toBe(false);
  });
});
