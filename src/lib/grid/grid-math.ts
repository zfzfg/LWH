import {
  barSeconds,
  barSecondsAt,
  barSecondsForBpm,
  barStartSec,
  saturateBarIndex,
  tempoSegmentAtBar,
  tempoSegmentsOf,
  type Grid,
  type TempoSegment,
} from '@/lib/project/types';

export const MIN_BPM = 30;
export const MAX_BPM = 320;
const MIN_SEGMENT_GAP_SEC = 0.05;
// Quotients at exact bar/beat lines can land a few ulp below the integer
// (e.g. bar 2 at 30 BPM in 2/4 from 0.37 s), so floors gain this tolerance
// in bar/beat units (~ns) to keep time↔bar↔beat round-trips exact there.
const LINE_EPSILON = 1e-9;

function clampBpm(bpm: number): number {
  const clamped = Math.min(MAX_BPM, Math.max(MIN_BPM, bpm));
  return Math.round(clamped * 10000) / 10000;
}

/** Beats per bar as Rust counts it (`max(1, beats_per_bar)`); non-finite → 1. */
function effectiveBeatsPerBar(grid: Grid): number {
  return Number.isFinite(grid.beatsPerBar) && grid.beatsPerBar > 1 ? grid.beatsPerBar : 1;
}

/**
 * Recomputes `startBar` values from `fromIndex` onwards so every segment keeps
 * its audio `startSec` while `barStartSec` stays monotonic across segments.
 */
function recomputeSegmentStartBars(
  segments: TempoSegment[],
  beatsPerBar: number,
  fromIndex = 0,
): TempoSegment[] {
  const next = segments.map((s) => ({ ...s }));
  const start = Math.max(0, fromIndex);
  for (let i = start; i < next.length - 1; i++) {
    const cur = next[i];
    const following = next[i + 1];
    if (!cur || !following) continue;
    const barDur = beatsPerBar * (60 / cur.bpm);
    const span = Math.max(0, following.startSec - cur.startSec);
    const barsInSeg = barDur > 0 ? Math.max(1, Math.round(span / barDur)) : 1;
    following.startBar = cur.startBar + barsInSeg;
  }
  return next;
}

/** 0-based index of the active segment in `tempoSegmentsOf(grid)` at `sec`. */
export function segmentIndexAtSec(grid: Grid, sec: number): number {
  const segments = tempoSegmentsOf(grid);
  let index = 0;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg && seg.startSec <= sec) index = i;
  }
  return index;
}

/**
 * Seconds per beat unit in `barIndex` (0-based; default bar 0). The unit
 * `bpm` counts (plan D09); piecewise under a tempo map (S06b).
 */
export function beatUnitSecondsAt(grid: Grid, barIndex = 0): number {
  return barSecondsAt(grid, barIndex) / grid.beatsPerBar;
}

/** Seconds per beat unit of the first segment (legacy convenience). */
export function beatUnitSeconds(grid: Pick<Grid, 'bpm' | 'beatsPerBar' | 'beatUnit'>): number {
  return barSeconds(grid) / grid.beatsPerBar;
}

/** Position inside the grid at `sec` seconds (piecewise, S06b). */
export interface GridPosition {
  /** True while the playhead is before the first downbeat ("Vorlauf"). */
  preRoll: boolean;
  /** 0-based bar index (negative in the pre-roll). */
  barIndex: number;
  /** 1-based bar number for display (clamped to ≥ 1). */
  bar: number;
  /** 1-based beat within the bar. */
  beat: number;
  /** Ticks per bar for display. */
  beatsPerBar: number;
  /** Fraction through the current beat (`0..1`). */
  beatPhase: number;
  /** Fraction through the current bar (`0..1`). */
  barPhase: number;
  /** Grid-unit BPM of the segment covering this position (S06b). */
  bpm: number;
}

/**
 * 0-based bar index containing `sec`; the segment is chosen by start time.
 * When a segment's own bar lines end before the next segment starts (a gap
 * left by two independently fitted phases), its last bar stretches up to
 * the next segment: the result always satisfies
 * `barStartSec(i) <= sec < barStartSec(i + 1)` after the first downbeat (S06c).
 */
export function barIndexAtSec(grid: Grid, sec: number): number {
  const segments = tempoSegmentsOf(grid)
    .slice()
    .sort((a, b) => a.startBar - b.startBar);
  let index = 0;
  segments.forEach((candidate, i) => {
    if (candidate.startSec <= sec) index = i;
  });
  const seg = segments[index] ?? { startBar: 0, bpm: grid.bpm, startSec: grid.firstDownbeatSec };
  // Guarded duration like Rust `bar_duration_for_bpm` (via barSecondsForBpm):
  // beats count at least 1 and bpm floors at 1e-9, so invalid tempos yield
  // a huge finite bar instead of Inf/NaN. Only BPM +Inf gives duration 0.
  const barDur = barSecondsForBpm(grid.beatsPerBar, seg.bpm);
  if (!(barDur > 0)) return seg.startBar;
  // Saturate like Rust's i64 cast + saturating add: ±Inf sec → ±2^63 bars,
  // NaN sec → the segment's start bar (its quotient casts to 0 in Rust).
  const barsIn = saturateBarIndex(Math.floor((sec - seg.startSec) / barDur + LINE_EPSILON));
  const bar = saturateBarIndex(seg.startBar + barsIn);
  const next = segments[index + 1];
  return next && sec < next.startSec ? Math.min(bar, next.startBar - 1) : bar;
}

/** Actual length of bar `barIndex` between its bar line and the next (S06c). */
function barSpanSec(grid: Grid, barIndex: number): number {
  return barStartSec(grid, barIndex + 1) - barStartSec(grid, barIndex);
}

/** Time of global 0-based beat `beatIndex` (0 = first downbeat beat 1). */
export function beatTimeSec(grid: Grid, beatIndex: number): number {
  const perBar = effectiveBeatsPerBar(grid);
  // Saturate like Rust's i64 beat index: ±Inf → ±2^63 beats, NaN → beat 0.
  const beat = saturateBarIndex(beatIndex);
  const bar = Math.floor(beat / perBar);
  const inBar = beat - bar * perBar;
  return barStartSec(grid, bar) + inBar * (barSpanSec(grid, bar) / perBar);
}

/** Global 0-based beat index containing `sec` (may be negative). */
export function beatIndexAtSec(grid: Grid, sec: number): number {
  const bar = barIndexAtSec(grid, sec);
  const perBar = effectiveBeatsPerBar(grid);
  const unit = barSpanSec(grid, bar) / perBar;
  if (!(unit > 0)) return saturateBarIndex(bar * perBar);
  const rawInBar = Math.floor((sec - barStartSec(grid, bar)) / unit + LINE_EPSILON);
  // A NaN quotient (NaN sec) casts to 0 in Rust; ±Inf saturate via the clamp.
  const inBar = Number.isNaN(rawInBar) ? 0 : rawInBar;
  const clamped = Math.min(perBar - 1, Math.max(0, inBar));
  return saturateBarIndex(bar * perBar + clamped);
}

/** Musical position of `sec` in `grid`. */
export function positionAt(grid: Grid, sec: number): GridPosition {
  const barIndex = barIndexAtSec(grid, sec);
  const perBar = effectiveBeatsPerBar(grid);
  const barStart = barStartSec(grid, barIndex);
  const barDur = barSpanSec(grid, barIndex);
  const unit = barDur / perBar;
  const inBar = sec - barStart;
  // NaN sec lands on the segment start bar (see barIndexAtSec): its beat
  // quotient is NaN and counts as beat 0 here, like Rust's cast to 0.
  const rawBeat = Math.floor(inBar / unit + LINE_EPSILON);
  const beatIndex = Math.min(perBar - 1, Math.max(0, Number.isNaN(rawBeat) ? 0 : rawBeat));
  const seg = tempoSegmentAtBar(grid, barIndex);
  return {
    preRoll: sec < grid.firstDownbeatSec,
    barIndex,
    bar: Math.max(1, barIndex + 1),
    beat: beatIndex + 1,
    beatsPerBar: grid.beatsPerBar,
    beatPhase: unit > 0 && Number.isFinite(inBar) ? ((inBar - beatIndex * unit) / unit + 1) % 1 : 0,
    barPhase: barDur > 0 && Number.isFinite(inBar) ? inBar / barDur : 0,
    bpm: seg.bpm,
  };
}

/**
 * Length of a count-in of `bars` bars before `sec` (S08): bars × beats per
 * bar at the tempo playing at `sec` – the same rule as the engine's
 * `count_in_plan` (Rust).
 */
export function countInSeconds(grid: Grid, sec: number, bars: number): number {
  if (bars <= 0) return 0;
  const { bpm } = positionAt(grid, sec);
  return bpm > 0 ? (bars * grid.beatsPerBar * 60) / bpm : 0;
}

/**
 * Whole beats left in a running count-in, clamped to `bars * beatsPerBar` so
 * audio output latency at the start never flashes an extra beat (S08).
 */
export function countInBeatsLeft(remainingSec: number, bpm: number, maxBeats: number): number {
  if (!(remainingSec > 0) || !(bpm > 0)) return 0;
  const beats = Math.max(1, Math.ceil(remainingSec / (60 / bpm) - 1e-6));
  return maxBeats > 0 ? Math.min(maxBeats, beats) : beats;
}

/**
 * Bars covered by `durationSec` (the last, possibly partial bar counts; at
 * least 1). Mirrors `lwh_core::analysis::structure::total_bars_for` (S06c).
 */
export function totalBarsFor(grid: Grid, durationSec: number): number {
  if (!(grid.bpm > 0) || durationSec <= grid.firstDownbeatSec) return 1;
  let count = barIndexAtSec(grid, durationSec) + 1;
  // `durationSec` exactly on a bar line starts no new bar.
  if (count > 1 && barStartSec(grid, count - 1) >= durationSec) count -= 1;
  return Math.max(1, count);
}

/** Index of the bar line nearest to `sec` (S06c). */
export function nearestBarIndex(grid: Grid, sec: number): number {
  const bar = barIndexAtSec(grid, sec);
  const start = barStartSec(grid, bar);
  const next = barStartSec(grid, bar + 1);
  return next - sec < sec - start ? bar + 1 : bar;
}

/** Start time of the bar with 0-based index `barIndex` (may be negative). */
export function barIndexStartSec(grid: Grid, barIndex: number): number {
  return barStartSec(grid, barIndex);
}

/** Nearest beat time to `sec` (beats extend backwards into the pre-roll). */
export function snapToBeat(grid: Grid, sec: number): number {
  const pos = positionAt(grid, sec);
  const globalBeat = pos.barIndex * grid.beatsPerBar + (pos.beat - 1);
  const candidates = [globalBeat - 1, globalBeat, globalBeat + 1].map((b) => beatTimeSec(grid, b));
  return candidates.reduce((a, t) => (Math.abs(t - sec) < Math.abs(a - sec) ? t : a));
}

/** Nearest bar start to `sec`. */
export function snapToBar(grid: Grid, sec: number): number {
  const barIndex = barIndexAtSec(grid, sec);
  const candidates = [barIndex - 1, barIndex, barIndex + 1].map((b) => barStartSec(grid, b));
  return candidates.reduce((a, t) => (Math.abs(t - sec) < Math.abs(a - sec) ? t : a));
}

/**
 * Target of "previous bar": the start of the current bar, or the bar before
 * when already (nearly) at its start.
 */
export function previousBarSec(grid: Grid, sec: number): number {
  const barIndex = barIndexAtSec(grid, sec);
  const currentStart = barStartSec(grid, barIndex);
  return sec > currentStart + 0.01 ? currentStart : barStartSec(grid, barIndex - 1);
}

/** Target of "next bar": the start of the following bar. */
export function nextBarSec(grid: Grid, sec: number): number {
  return barStartSec(grid, barIndexAtSec(grid, sec) + 1);
}

/** Grid shifted by `deltaSec` (downbeat clamped into `[0, maxSec]`). */
export function shiftGrid(grid: Grid, deltaSec: number, maxSec = Number.POSITIVE_INFINITY): Grid {
  const first = Math.min(maxSec, Math.max(0, grid.firstDownbeatSec + deltaSec));
  const applied = first - grid.firstDownbeatSec;
  return {
    ...grid,
    firstDownbeatSec: first,
    tempoSegments: grid.tempoSegments.map((seg) => ({
      ...seg,
      startSec: seg.startSec + applied,
    })),
    source: 'manual',
  };
}

/**
 * BPM estimated from tap timestamps (ms). Uses the median interval and drops
 * intervals that deviate by more than 40 % (missed/extra taps). Returns `null`
 * with fewer than 3 usable intervals.
 */
export function bpmFromTaps(tapTimesMs: readonly number[]): number | null {
  if (tapTimesMs.length < 3) return null;
  const intervals: number[] = [];
  for (let i = 1; i < tapTimesMs.length; i++) {
    const d = (tapTimesMs[i] ?? 0) - (tapTimesMs[i - 1] ?? 0);
    if (d > 150 && d < 2500) intervals.push(d);
  }
  if (intervals.length < 2) return null;
  const sorted = [...intervals].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (median <= 0) return null;
  const kept = intervals.filter((d) => Math.abs(d - median) / median <= 0.4);
  if (kept.length < 2) return null;
  const mean = kept.reduce((a, b) => a + b, 0) / kept.length;
  const bpm = 60_000 / mean;
  return bpm >= 30 && bpm <= 320 ? bpm : null;
}

/**
 * Grid with a new tempo; the downbeat position is kept. A manual tempo
 * replaces the whole map with a constant tempo (S06b): detected segments
 * are discarded rather than silently rescaled. Non-finite or non-positive
 * values leave the grid unchanged (like {@link withSegmentBpm}).
 */
export function withBpm(grid: Grid, bpm: number): Grid {
  if (!Number.isFinite(bpm) || bpm <= 0) return grid;
  return { ...grid, bpm, tempoSegments: [], source: 'manual' };
}

/**
 * Grid with a new BPM for a single tempo segment (`segmentIndex`), preserving
 * every other segment and anchoring each segment's `startSec` in the audio
 * while updating subsequent `startBar` values monotonically (S08c).
 */
export function withSegmentBpm(grid: Grid, segmentIndex: number, bpm: number): Grid {
  if (!Number.isFinite(bpm) || bpm <= 0) return grid;
  const cleanBpm = clampBpm(bpm);
  if (grid.tempoSegments.length <= 1) {
    return withBpm(grid, cleanBpm);
  }
  const target = grid.tempoSegments[segmentIndex];
  if (!target) return grid;
  const updated = grid.tempoSegments.map((seg, i) =>
    i === segmentIndex ? { ...seg, bpm: cleanBpm } : { ...seg },
  );
  const recomputed = recomputeSegmentStartBars(updated, grid.beatsPerBar, segmentIndex);
  return {
    ...grid,
    bpm: recomputed[0]?.bpm ?? grid.bpm,
    tempoSegments: recomputed,
    source: 'manual',
  };
}

/**
 * Scales every segment's tempo by `factor` (used by global `×2`/`÷2` on a
 * tempo map so per-segment ratios and boundaries stay intact, S08c).
 */
export function scaleGridTempo(grid: Grid, factor: number): Grid {
  if (!Number.isFinite(factor) || factor <= 0) return grid;
  if (grid.tempoSegments.length <= 1) {
    return withBpm(grid, clampBpm(grid.bpm * factor));
  }
  const scaled = grid.tempoSegments.map((seg) => ({
    ...seg,
    bpm: clampBpm(seg.bpm * factor),
  }));
  const recomputed = recomputeSegmentStartBars(scaled, grid.beatsPerBar, 0);
  return {
    ...grid,
    bpm: recomputed[0]?.bpm ?? grid.bpm,
    tempoSegments: recomputed,
    source: 'manual',
  };
}

/**
 * Shifts a single segment's start time (`startSec`), clamped safely between
 * its neighbouring segments (or `[0, maxSec]`), without moving other segments.
 */
export function shiftTempoSegment(
  grid: Grid,
  segmentIndex: number,
  deltaSec: number,
  maxSec = Number.POSITIVE_INFINITY,
): Grid {
  if (grid.tempoSegments.length <= 1) {
    return shiftGrid(grid, deltaSec, maxSec);
  }
  const target = grid.tempoSegments[segmentIndex];
  if (!target || !Number.isFinite(deltaSec)) return grid;
  const prev = grid.tempoSegments[segmentIndex - 1];
  const next = grid.tempoSegments[segmentIndex + 1];
  const minBound = prev ? prev.startSec + MIN_SEGMENT_GAP_SEC : 0;
  const maxBound = next ? next.startSec - MIN_SEGMENT_GAP_SEC : maxSec;
  if (maxBound < minBound) return grid;
  const nextStart = Math.min(maxBound, Math.max(minBound, target.startSec + deltaSec));
  const updated = grid.tempoSegments.map((seg, i) =>
    i === segmentIndex ? { ...seg, startSec: nextStart } : { ...seg },
  );
  const recomputed = recomputeSegmentStartBars(
    updated,
    grid.beatsPerBar,
    Math.max(0, segmentIndex - 1),
  );
  return {
    ...grid,
    firstDownbeatSec: recomputed[0]?.startSec ?? grid.firstDownbeatSec,
    tempoSegments: recomputed,
    source: 'manual',
  };
}

/**
 * Restores a single segment's BPM and start time from a reference segment
 * (e.g. the detected analysis segment), clamped safely between neighbours.
 */
export function resetTempoSegment(
  grid: Grid,
  segmentIndex: number,
  reference: TempoSegment,
  maxSec = Number.POSITIVE_INFINITY,
): Grid {
  if (grid.tempoSegments.length <= 1) {
    return {
      ...grid,
      bpm: clampBpm(reference.bpm),
      firstDownbeatSec: Math.min(maxSec, Math.max(0, reference.startSec)),
      tempoSegments: [],
      source: 'manual',
    };
  }
  const target = grid.tempoSegments[segmentIndex];
  if (!target) return grid;
  const prev = grid.tempoSegments[segmentIndex - 1];
  const next = grid.tempoSegments[segmentIndex + 1];
  const minBound = prev ? prev.startSec + MIN_SEGMENT_GAP_SEC : 0;
  const maxBound = next ? next.startSec - MIN_SEGMENT_GAP_SEC : maxSec;
  const nextStart =
    maxBound >= minBound
      ? Math.min(maxBound, Math.max(minBound, reference.startSec))
      : target.startSec;
  const updated = grid.tempoSegments.map((seg, i) =>
    i === segmentIndex ? { ...seg, bpm: clampBpm(reference.bpm), startSec: nextStart } : { ...seg },
  );
  const recomputed = recomputeSegmentStartBars(
    updated,
    grid.beatsPerBar,
    Math.max(0, segmentIndex - 1),
  );
  return {
    ...grid,
    bpm: recomputed[0]?.bpm ?? grid.bpm,
    firstDownbeatSec: recomputed[0]?.startSec ?? grid.firstDownbeatSec,
    tempoSegments: recomputed,
    source: 'manual',
  };
}

/** Grid with a new meter; tempo (beats per minute) and downbeat are kept. */
export function withMeter(grid: Grid, beatsPerBar: number, beatUnit: 2 | 4 | 8): Grid {
  if (grid.tempoSegments.length <= 1) {
    return { ...grid, beatsPerBar, beatUnit, source: 'manual' };
  }
  const recomputed = recomputeSegmentStartBars(grid.tempoSegments, beatsPerBar, 0);
  return { ...grid, beatsPerBar, beatUnit, tempoSegments: recomputed, source: 'manual' };
}
