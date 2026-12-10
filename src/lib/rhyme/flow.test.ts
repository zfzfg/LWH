import { describe, expect, it } from 'vitest';
import type { Grid } from '@/lib/project/types';
import { computeLineFlow, computeLineFlows } from './flow';

const GRID: Grid = {
  bpm: 92,
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0,
  source: 'manual',
  locked: false,
  tempoSegments: [],
};

const section = { startBar: 0, barsPerLine: 1 as const };

describe('flow meter (S11)', () => {
  it('computes density per beat and per second', () => {
    const flow = computeLineFlow(12, GRID, section, 0, 7);
    expect(flow.beats).toBe(4);
    expect(flow.perBeat).toBeCloseTo(3);
    expect(flow.durationSec).toBeCloseTo(4 * (60 / 92));
    expect(flow.perSecond).toBeCloseTo(12 / (4 * (60 / 92)));
    expect(flow.level).toBe('ok');
    expect(flow.fill).toBeCloseTo(3 / 4.5);
  });

  it('flags sparse, dense and barely-rappable lines', () => {
    expect(computeLineFlow(2, GRID, section, 0, 7).level).toBe('sparse');
    expect(computeLineFlow(20, GRID, section, 0, 99).level).toBe('dense');
    const fast: Grid = { ...GRID, bpm: 180 };
    const flow = computeLineFlow(12, fast, section, 0, 7);
    expect(flow.perSecond).toBeCloseTo(9);
    expect(flow.level).toBe('tooFast');
  });

  it('respects barsPerLine and the tempo map', () => {
    const flows = computeLineFlows({
      syllablesByLine: [8, undefined, 8],
      grid: { ...GRID, tempoSegments: [{ startBar: 1, bpm: 184, startSec: 4 * (60 / 92) }] },
      section: { startBar: 0, barsPerLine: 0.5 },
      warnPerSecond: 7,
    });
    // Half bars: 2 beats per line.
    expect(flows.get(0)?.beats).toBe(2);
    expect(flows.get(0)?.perBeat).toBeCloseTo(4);
    expect(flows.get(1)).toBeUndefined();
    // Line 3 (index 2) starts at bar 1, inside the fast segment.
    expect(flows.get(2)?.durationSec).toBeCloseTo(2 * (60 / 184));
    expect(flows.get(2)?.deltaPerBeat).toBeCloseTo(0);
  });

  it('reports the delta to the previous sung line', () => {
    const flows = computeLineFlows({
      syllablesByLine: [8, 0, 16],
      grid: GRID,
      section,
      warnPerSecond: 7,
    });
    expect(flows.get(0)?.deltaPerBeat).toBeNull();
    expect(flows.get(1)).toBeUndefined();
    expect(flows.get(2)?.deltaPerBeat).toBeCloseTo(2);
  });
});
