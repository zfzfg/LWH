import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { barStartSec, type Grid } from '@/lib/project/types';
import {
  barIndexAtSec,
  barIndexStartSec,
  beatIndexAtSec,
  beatTimeSec,
  bpmFromTaps,
  beatUnitSeconds,
  countInBeatsLeft,
  countInSeconds,
  nearestBarIndex,
  nextBarSec,
  positionAt,
  previousBarSec,
  totalBarsFor,
  resetTempoSegment,
  scaleGridTempo,
  segmentIndexAtSec,
  shiftGrid,
  shiftTempoSegment,
  snapToBar,
  snapToBeat,
  withBpm,
  withMeter,
  withSegmentBpm,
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

// Rust `i64::MAX as f64` rounds to 2^63; `i64::MIN as f64` is exactly -2^63.
const BAR_INDEX_MAX = 2 ** 63;
const BAR_INDEX_MIN = -(2 ** 63);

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

  it('rejects invalid bpm in withBpm like withSegmentBpm', () => {
    for (const bpm of [0, -120, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(withBpm(grid, bpm)).toBe(grid);
    }
    const manual = withBpm(
      { ...grid, tempoSegments: [{ startBar: 0, bpm: 120, startSec: 0.5 }] },
      90,
    );
    expect(manual).toMatchObject({ bpm: 90, source: 'manual' });
    expect(manual.tempoSegments).toEqual([]);
  });

  it('estimates BPM from taps with outlier rejection', () => {
    expect(bpmFromTaps([0, 500, 1000, 1500])).toBeCloseTo(120);
    expect(bpmFromTaps([0, 652, 1304, 1956, 2608])).toBeCloseTo(92, 0);
    // One missed tap (double interval) is rejected.
    expect(bpmFromTaps([0, 500, 1000, 2000, 2500])).toBeCloseTo(120, 0);
    expect(bpmFromTaps([0, 500])).toBeNull();
    expect(bpmFromTaps([0, 40, 80, 120])).toBeNull();
  });

  it('keeps bar lookups consistent when segment phases leave a gap or overlap (S06c)', () => {
    // Segment 0 bars (2 s) end at 8.5 s, but segment 1 starts at 9.1 s (gap)
    // or 8.1 s (overlap): the boundary bar stretches/shrinks instead of
    // reporting a bar whose start lies after the position.
    for (const nextStart of [9.1, 8.1]) {
      const map: Grid = {
        ...grid,
        tempoSegments: [
          { startBar: 0, bpm: 120, startSec: 0.5 },
          { startBar: 4, bpm: 90, startSec: nextStart },
        ],
      };
      const at = (sec: number) => barIndexAtSec(map, sec);
      expect(at(nextStart - 0.01)).toBe(3);
      expect(at(nextStart)).toBe(4);
      expect(positionAt(map, nextStart - 0.01)).toMatchObject({ bar: 4, beat: 4 });
    }
  });

  it('maps exact bar and beat lines to themselves (floating-point lines)', () => {
    // Regression: quotients at these lines land a few ulp below the integer,
    // so the plain floor reported the previous bar/beat at the line itself.
    const cases: { bpm: number; beatsPerBar: number; first: number; bar: number }[] = [
      { bpm: 30, beatsPerBar: 2, first: 0.37, bar: 2 },
      { bpm: 33, beatsPerBar: 2, first: 0, bar: 333 },
      { bpm: 33, beatsPerBar: 2, first: 0, bar: 1000 },
    ];
    for (const c of cases) {
      const g: Grid = {
        ...grid,
        bpm: c.bpm,
        beatsPerBar: c.beatsPerBar,
        firstDownbeatSec: c.first,
      };
      const at = barStartSec(g, c.bar);
      expect(barIndexAtSec(g, at)).toBe(c.bar);
      expect(positionAt(g, at)).toMatchObject({ barIndex: c.bar, beat: 1 });
    }
    const odd: Grid = { ...grid, bpm: 31, beatsPerBar: 2, firstDownbeatSec: 0 };
    expect(beatIndexAtSec(odd, beatTimeSec(odd, 15))).toBe(15);
  });

  it('uses the guarded bar duration for invalid segment bpm (Rust parity)', () => {
    // Rust `bar_duration_for_bpm` floors bpm at 1e-9 (NaN lands there too);
    // barIndexAtSec must use that effective duration, not Inf/NaN.
    for (const bpm of [0, -120, Number.NaN]) {
      const g: Grid = { ...grid, bpm, tempoSegments: [{ startBar: 0, bpm, startSec: 0.5 }] };
      expect(barIndexAtSec(g, 0.5)).toBe(0);
      expect(barIndexAtSec(g, barStartSec(g, 1))).toBe(1);
      // Mid-bar before the line (1 s before it would fall inside LINE_EPSILON).
      expect(barIndexAtSec(g, 0.5 + (barStartSec(g, 1) - 0.5) / 2)).toBe(0);
    }
    const segmentedInvalid: Grid = {
      ...grid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: 0, startSec: 8.5 },
      ],
    };
    expect(barIndexAtSec(segmentedInvalid, barStartSec(segmentedInvalid, 5))).toBe(5);
    // BPM +Inf keeps the zero-length-bar rule: stay at the segment start.
    const infinite: Grid = { ...grid, bpm: Number.POSITIVE_INFINITY };
    expect(barIndexAtSec(infinite, 10)).toBe(0);
  });

  it('treats beatsPerBar 0 as one beat per bar in bar and beat lookups', () => {
    const zeroBeats: Grid = { ...grid, beatsPerBar: 0 };
    // Effective bar = 1 beat at 120 BPM = 0.5 s from the 0.5 s downbeat.
    expect(barIndexAtSec(zeroBeats, 0.5)).toBe(0);
    expect(barIndexAtSec(zeroBeats, 1.0)).toBe(1);
    expect(barIndexAtSec(zeroBeats, 1.49)).toBe(1);
    expect(beatIndexAtSec(zeroBeats, 1.0)).toBe(1);
    expect(beatIndexAtSec(zeroBeats, 1.49)).toBe(1);
  });

  it('saturates bar, beat and position lookups on non-finite sec (Rust parity)', () => {
    // Rust casts saturate to i64::MAX/MIN (project.rs tests); `NaN as i64`
    // is 0, so NaN lands on the first segment's start bar.
    expect(barIndexAtSec(grid, Number.POSITIVE_INFINITY)).toBe(BAR_INDEX_MAX);
    expect(barIndexAtSec(grid, Number.NEGATIVE_INFINITY)).toBe(BAR_INDEX_MIN);
    expect(barIndexAtSec(grid, Number.NaN)).toBe(0);
    const segmented: Grid = {
      ...grid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: 60, startSec: 8.5 },
      ],
    };
    expect(barIndexAtSec(segmented, Number.POSITIVE_INFINITY)).toBe(BAR_INDEX_MAX);
    expect(barIndexAtSec(segmented, Number.NEGATIVE_INFINITY)).toBe(BAR_INDEX_MIN);
    expect(barIndexAtSec(segmented, Number.NaN)).toBe(0);

    expect(beatIndexAtSec(grid, Number.POSITIVE_INFINITY)).toBe(BAR_INDEX_MAX);
    expect(beatIndexAtSec(grid, Number.NEGATIVE_INFINITY)).toBe(BAR_INDEX_MIN);
    expect(beatIndexAtSec(grid, Number.NaN)).toBe(0);

    const atInf = positionAt(grid, Number.POSITIVE_INFINITY);
    expect(atInf).toMatchObject({
      barIndex: BAR_INDEX_MAX,
      bar: BAR_INDEX_MAX,
      beat: 4,
      preRoll: false,
    });
    expect(atInf.barPhase).toBe(0);
    expect(atInf.beatPhase).toBe(0);
    const atNegInf = positionAt(grid, Number.NEGATIVE_INFINITY);
    expect(atNegInf).toMatchObject({ barIndex: BAR_INDEX_MIN, bar: 1, beat: 1, preRoll: true });
    expect(atNegInf.barPhase).toBe(0);
    expect(atNegInf.beatPhase).toBe(0);
    const atNaN = positionAt(grid, Number.NaN);
    expect(atNaN).toMatchObject({ barIndex: 0, bar: 1, beat: 1, preRoll: false });
    expect(atNaN.barPhase).toBe(0);
    expect(atNaN.beatPhase).toBe(0);
  });

  it('saturates beat times and keeps bar helpers finite on non-finite sec', () => {
    expect(beatTimeSec(grid, Number.POSITIVE_INFINITY)).toBe(barStartSec(grid, BAR_INDEX_MAX / 4));
    expect(beatTimeSec(grid, Number.NEGATIVE_INFINITY)).toBe(barStartSec(grid, BAR_INDEX_MIN / 4));
    expect(beatTimeSec(grid, Number.NaN)).toBe(barStartSec(grid, 0));

    expect(nearestBarIndex(grid, Number.POSITIVE_INFINITY)).toBe(BAR_INDEX_MAX);
    expect(nearestBarIndex(grid, Number.NEGATIVE_INFINITY)).toBe(BAR_INDEX_MIN);
    expect(nearestBarIndex(grid, Number.NaN)).toBe(0);
    expect(totalBarsFor(grid, Number.NaN)).toBe(1);
    expect(totalBarsFor(grid, Number.NEGATIVE_INFINITY)).toBe(1);
    expect(totalBarsFor(grid, Number.POSITIVE_INFINITY)).toBe(BAR_INDEX_MAX);

    for (const sec of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(Number.isFinite(snapToBar(grid, sec))).toBe(true);
      expect(Number.isFinite(snapToBeat(grid, sec))).toBe(true);
      expect(Number.isFinite(previousBarSec(grid, sec))).toBe(true);
      expect(Number.isFinite(nextBarSec(grid, sec))).toBe(true);
      expect(Number.isFinite(barIndexStartSec(grid, sec))).toBe(true);
    }
  });

  it('property: exact bar and beat lines round-trip for any tempo and meter', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 30, max: 320, noNaN: true }),
        fc.constantFrom(2, 3, 4, 5, 6, 7, 12),
        fc.double({ min: 0, max: 2, noNaN: true }),
        fc.integer({ min: 0, max: 2000 }),
        fc.nat(11),
        (bpm, beatsPerBar, firstDownbeatSec, bar, beatInBarRaw) => {
          const g: Grid = { ...grid, bpm, beatsPerBar, firstDownbeatSec, tempoSegments: [] };
          const start = barStartSec(g, bar);
          expect(barIndexAtSec(g, start)).toBe(bar);
          const pos = positionAt(g, start);
          expect(pos.barIndex).toBe(bar);
          expect(pos.beat).toBe(1);
          expect(pos.beatPhase).toBeCloseTo(0, 6);
          expect(pos.barPhase).toBeCloseTo(0, 6);
          const beat = bar * beatsPerBar + (beatInBarRaw % beatsPerBar);
          expect(beatIndexAtSec(g, beatTimeSec(g, beat))).toBe(beat);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('estimates count-in length and clamps remaining beat display (S08)', () => {
    expect(countInSeconds(grid, 0.5, 1)).toBeCloseTo(2, 6);
    expect(countInSeconds(grid, 0.5, 2)).toBeCloseTo(4, 6);
    // Audio latency slightly above 4 beats must not flash "5".
    expect(countInBeatsLeft(2.02, 120, 4)).toBe(4);
    expect(countInBeatsLeft(1.49, 120, 4)).toBe(3);
    expect(countInBeatsLeft(0, 120, 4)).toBe(0);
  });

  it('property: every position lies inside its bar and beat (S06c)', () => {
    const segmentArb = fc.record({
      bars: fc.integer({ min: 1, max: 12 }),
      bpm: fc.double({ min: 60, max: 200, noNaN: true }),
      jitterCs: fc.integer({ min: -30, max: 30 }),
    });
    fc.assert(
      fc.property(
        fc.array(segmentArb, { minLength: 1, maxLength: 4 }),
        fc.integer({ min: 2, max: 7 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.nat(),
        // Integer centiseconds: fast-check biases doubles towards extremes,
        // which would rarely land inside a 0–0.3 s gap.
        fc.integer({ min: -40, max: 40 }),
        (specs, beatsPerBar, where, pick, offsetCs) => {
          let startBar = 0;
          let startSec = 0.4;
          const tempoSegments = specs.map((spec, i) => {
            const seg = {
              startBar,
              bpm: spec.bpm,
              startSec: i === 0 ? startSec : startSec + spec.jitterCs / 100,
            };
            startBar += spec.bars;
            startSec = seg.startSec + spec.bars * beatsPerBar * (60 / spec.bpm);
            return seg;
          });
          // Keep segment starts strictly increasing (a valid map).
          for (let i = 1; i < tempoSegments.length; i++) {
            const prev = tempoSegments[i - 1];
            const cur = tempoSegments[i];
            if (prev && cur && cur.startSec <= prev.startSec + 0.05) return;
          }
          const map: Grid = {
            ...grid,
            beatsPerBar,
            bpm: tempoSegments[0]?.bpm ?? 120,
            firstDownbeatSec: 0.4,
            tempoSegments,
          };
          // Half the samples land within ±0.4 s of a segment start, where
          // independently fitted phases leave gaps or overlaps.
          const boundary = tempoSegments[pick % tempoSegments.length]?.startSec ?? 0.4;
          const sec =
            where < 0.5
              ? Math.max(0.4, boundary + offsetCs / 100)
              : 0.4 + where * (startSec - 0.4 + 5);
          const bar = barIndexAtSec(map, sec);
          expect(barStartSec(map, bar)).toBeLessThanOrEqual(sec + 1e-9);
          expect(sec).toBeLessThan(barStartSec(map, bar + 1) + 1e-9);
          const beat = beatIndexAtSec(map, sec);
          expect(beatTimeSec(map, beat)).toBeLessThanOrEqual(sec + 1e-9);
          expect(sec).toBeLessThan(beatTimeSec(map, beat + 1) + 1e-9);
          const pos = positionAt(map, sec);
          expect(pos.barPhase).toBeGreaterThanOrEqual(-1e-9);
          expect(pos.barPhase).toBeLessThan(1 + 1e-9);
          expect(pos.beat).toBeGreaterThanOrEqual(1);
          expect(pos.beat).toBeLessThanOrEqual(beatsPerBar);
        },
      ),
      { numRuns: 500 },
    );
  });

  it('edits individual segment BPMs, scales, nudges and resets without dropping neighbours (S08c)', () => {
    // 4 bars at 120 BPM (2 s/bar -> 8.5 s) then 90 BPM from 8.5 s.
    const segmented: Grid = {
      ...grid,
      tempoSegments: [
        { startBar: 0, bpm: 120, startSec: 0.5 },
        { startBar: 4, bpm: 90, startSec: 8.5 },
      ],
    };

    expect(segmentIndexAtSec(segmented, 0.2)).toBe(0);
    expect(segmentIndexAtSec(segmented, 4.0)).toBe(0);
    expect(segmentIndexAtSec(segmented, 8.5)).toBe(1);

    // Editing segment 1 leaves segment 0 untouched.
    const seg1Changed = withSegmentBpm(segmented, 1, 100);
    expect(seg1Changed.bpm).toBe(120);
    expect(seg1Changed.tempoSegments).toEqual([
      { startBar: 0, bpm: 120, startSec: 0.5 },
      { startBar: 4, bpm: 100, startSec: 8.5 },
    ]);

    // Doubling segment 0 keeps segment 1 anchored at 8.5 s and updates its startBar to 8.
    const seg0Doubled = withSegmentBpm(segmented, 0, 240);
    expect(seg0Doubled.bpm).toBe(240);
    expect(seg0Doubled.tempoSegments[0]).toEqual({ startBar: 0, bpm: 240, startSec: 0.5 });
    expect(seg0Doubled.tempoSegments[1]).toEqual({ startBar: 8, bpm: 90, startSec: 8.5 });

    // Scaling all segments doubles both while keeping the map intact.
    const scaled = scaleGridTempo(segmented, 0.5);
    expect(scaled.tempoSegments[0]?.bpm).toBe(60);
    expect(scaled.tempoSegments[1]).toEqual({ startBar: 2, bpm: 45, startSec: 8.5 });

    // Shifting segment 1 moves only segment 1's startSec (clamped safely away from segment 0).
    const nudged = shiftTempoSegment(segmented, 1, 0.01, 60);
    expect(nudged.firstDownbeatSec).toBe(0.5);
    expect(nudged.tempoSegments[1]?.startSec).toBeCloseTo(8.51, 6);
    const clampedNudge = shiftTempoSegment(segmented, 1, -20, 60);
    expect(clampedNudge.tempoSegments[1]?.startSec).toBeCloseTo(0.55, 6);

    // Changing meter preserves segments and updates startBar monotonically.
    const threeFour = withMeter(segmented, 3, 4);
    expect(threeFour.tempoSegments).toHaveLength(2);
    expect(threeFour.tempoSegments[1]?.startBar).toBe(5);

    // Resetting segment 1 restores reference BPM and start time.
    const restored = resetTempoSegment(
      withSegmentBpm(nudged, 1, 110),
      1,
      { startBar: 4, bpm: 90, startSec: 8.5 },
      60,
    );
    expect(restored.tempoSegments[1]).toEqual({ startBar: 4, bpm: 90, startSec: 8.5 });
  });

  it('property: withSegmentBpm keeps bar start times strictly monotonic (S08c)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 45, max: 240, noNaN: true }),
        fc.double({ min: 45, max: 240, noNaN: true }),
        fc.integer({ min: 0, max: 1 }),
        (nextBpm0, nextBpm1, pick) => {
          const base: Grid = {
            ...grid,
            tempoSegments: [
              { startBar: 0, bpm: 102, startSec: 0.2 },
              { startBar: 4, bpm: 86, startSec: 9.6 },
              { startBar: 12, bpm: 95, startSec: 31.9 },
            ],
          };
          const edited = withSegmentBpm(base, pick, pick === 0 ? nextBpm0 : nextBpm1);
          for (let bar = 0; bar < 20; bar++) {
            expect(barStartSec(edited, bar)).toBeLessThan(barStartSec(edited, bar + 1));
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
