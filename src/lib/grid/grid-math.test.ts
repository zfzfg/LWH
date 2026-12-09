import { describe, expect, it } from 'vitest';
import type { Grid } from '@/lib/project/types';
import {
  barIndexStartSec,
  bpmFromTaps,
  beatUnitSeconds,
  nextBarSec,
  positionAt,
  previousBarSec,
  shiftGrid,
  snapToBar,
  snapToBeat,
} from './grid-math';

const grid: Grid = {
  bpm: 120, // beat 0.5 s, bar (4/4) 2 s
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.5,
  source: 'analysis',
  locked: false,
  tempoSegments: [],
};

describe('grid-math', () => {
  it('computes beat and bar seconds incl. 6/8', () => {
    expect(beatUnitSeconds(grid)).toBeCloseTo(0.5);
    // 6/8 at 240 eighth-notes/min → eighth = 0.25 s.
    const sixEight: Grid = {
      bpm: 240,
      beatsPerBar: 6,
      beatUnit: 8,
      firstDownbeatSec: 0,
      source: 'analysis',
      locked: false,
      tempoSegments: [],
    };
    expect(beatUnitSeconds(sixEight)).toBeCloseTo(0.25);
  });

  it('locates bars and beats, including the pre-roll', () => {
    expect(positionAt(grid, 0.5)).toMatchObject({ preRoll: false, bar: 1, beat: 1 });
    const p = positionAt(grid, 0.5 + 2 * 2 + 0.5); // bar 3, beat 2
    expect(p).toMatchObject({ bar: 3, beat: 2, preRoll: false });
    expect(p.barPhase).toBeCloseTo(0.25);
    expect(p.beatPhase).toBeCloseTo(0);

    const pre = positionAt(grid, 0.25);
    expect(pre.preRoll).toBe(true);
    expect(pre.bar).toBe(1); // clamped for display
    expect(pre.barIndex).toBe(-1);
  });

  it('snaps to beats and bars', () => {
    expect(snapToBeat(grid, 1.62)).toBeCloseTo(1.5, 6);
    expect(snapToBeat(grid, 1.78)).toBeCloseTo(2.0, 6);
    expect(snapToBar(grid, 3.4)).toBeCloseTo(2.5, 6);
    expect(snapToBar(grid, 0.2)).toBeCloseTo(0.5, 6);
    expect(barIndexStartSec(grid, 2)).toBeCloseTo(4.5, 6);
  });

  it('navigates bars with current-bar-start semantics', () => {
    expect(nextBarSec(grid, 0.5)).toBeCloseTo(2.5, 6); // at bar start → next bar
    expect(nextBarSec(grid, 1.2)).toBeCloseTo(2.5, 6);
    expect(previousBarSec(grid, 1.2)).toBeCloseTo(0.5, 6); // mid-bar → bar start
    expect(previousBarSec(grid, 0.5)).toBeCloseTo(-1.5, 6); // at start → previous bar
    expect(previousBarSec(grid, 2.5)).toBeCloseTo(0.5, 6);
  });

  it('shifts the downbeat clamped at zero', () => {
    expect(shiftGrid(grid, 0.01).firstDownbeatSec).toBeCloseTo(0.51, 6);
    expect(shiftGrid(grid, -5).firstDownbeatSec).toBe(0);
    expect(shiftGrid(grid, 99, 10).firstDownbeatSec).toBe(10);
    expect(shiftGrid(grid, 0.01).source).toBe('manual');
  });

  it('resolves bars, beats and snaps piecewise across a tempo change (S06b)', () => {
    // 120 BPM (2 s bars) for bars 1–4 from 0.5 s, then 60 BPM (4 s bars).
    const segmented: Grid = {
      bpm: 120,
      beatsPerBar: 4,
      beatUnit: 4,
      firstDownbeatSec: 0.5,
      source: 'analysis',
      locked: false,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: 60, startSec: 8.5 },
      ],
    };
    expect(barIndexStartSec(segmented, 3)).toBeCloseTo(6.5, 6);
    expect(barIndexStartSec(segmented, 4)).toBeCloseTo(8.5, 6);
    expect(barIndexStartSec(segmented, 5)).toBeCloseTo(12.5, 6);
    expect(positionAt(segmented, 6.5)).toMatchObject({ bar: 4, beat: 1, bpm: 120 });
    expect(positionAt(segmented, 8.5)).toMatchObject({ bar: 5, beat: 1, bpm: 60 });
    expect(positionAt(segmented, 10.6)).toMatchObject({ bar: 5, beat: 3, bpm: 60 });
    expect(snapToBeat(segmented, 10.4)).toBeCloseTo(10.5, 6); // 1 s beats at 60 BPM
    expect(snapToBar(segmented, 10.4)).toBeCloseTo(8.5, 6);
    expect(nextBarSec(segmented, 7.0)).toBeCloseTo(8.5, 6);
    expect(previousBarSec(segmented, 9.0)).toBeCloseTo(8.5, 6);
  });

  it('shifts all segment starts together and clears segments on manual BPM', () => {
    const segmented: Grid = {
      ...grid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: 60, startSec: 8.5 },
      ],
    };
    const shifted = shiftGrid(segmented, 0.25);
    expect(shifted.tempoSegments[1]?.startSec).toBeCloseTo(8.75, 6);
    expect(barIndexStartSec(shifted, 4)).toBeCloseTo(8.75, 6);
  });

  it('estimates BPM from taps with outlier rejection', () => {
    expect(bpmFromTaps([0, 500, 1000, 1500])).toBeCloseTo(120);
    expect(bpmFromTaps([0, 652, 1304, 1956, 2608])).toBeCloseTo(92, 0);
    // One missed tap (double interval) is rejected.
    expect(bpmFromTaps([0, 500, 1000, 2000, 2500])).toBeCloseTo(120, 0);
    expect(bpmFromTaps([0, 500])).toBeNull();
    expect(bpmFromTaps([0, 40, 80, 120])).toBeNull();
  });
});
