import {
  barSeconds,
  barSecondsAt,
  barStartSec,
  tempoSegmentAtBar,
  tempoSegmentsOf,
  type Grid,
} from '@/lib/project/types';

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
  const barDur = grid.beatsPerBar * (60 / seg.bpm);
  if (!(barDur > 0)) return seg.startBar;
  const bar = seg.startBar + Math.floor((sec - seg.startSec) / barDur);
  const next = segments[index + 1];
  return next && sec < next.startSec ? Math.min(bar, next.startBar - 1) : bar;
}

/** Actual length of bar `barIndex` between its bar line and the next (S06c). */
function barSpanSec(grid: Grid, barIndex: number): number {
  return barStartSec(grid, barIndex + 1) - barStartSec(grid, barIndex);
}

/** Time of global 0-based beat `beatIndex` (0 = first downbeat beat 1). */
export function beatTimeSec(grid: Grid, beatIndex: number): number {
  const perBar = Math.max(1, grid.beatsPerBar);
  const bar = Math.floor(beatIndex / perBar);
  const inBar = beatIndex - bar * perBar;
  return barStartSec(grid, bar) + inBar * (barSpanSec(grid, bar) / perBar);
}

/** Global 0-based beat index containing `sec` (may be negative). */
export function beatIndexAtSec(grid: Grid, sec: number): number {
  const bar = barIndexAtSec(grid, sec);
  const unit = barSpanSec(grid, bar) / grid.beatsPerBar;
  if (!(unit > 0)) return bar * grid.beatsPerBar;
  const inBar = Math.floor((sec - barStartSec(grid, bar)) / unit);
  const clamped = Math.min(grid.beatsPerBar - 1, Math.max(0, inBar));
  return bar * grid.beatsPerBar + clamped;
}

/** Musical position of `sec` in `grid`. */
export function positionAt(grid: Grid, sec: number): GridPosition {
  const barIndex = barIndexAtSec(grid, sec);
  const barStart = barStartSec(grid, barIndex);
  const barDur = barSpanSec(grid, barIndex);
  const unit = barDur / grid.beatsPerBar;
  const inBar = sec - barStart;
  const beatIndex = Math.min(grid.beatsPerBar - 1, Math.max(0, Math.floor(inBar / unit)));
  const seg = tempoSegmentAtBar(grid, barIndex);
  return {
    preRoll: sec < grid.firstDownbeatSec,
    barIndex,
    bar: Math.max(1, barIndex + 1),
    beat: beatIndex + 1,
    beatsPerBar: grid.beatsPerBar,
    beatPhase: unit > 0 ? ((inBar - beatIndex * unit) / unit + 1) % 1 : 0,
    barPhase: barDur > 0 ? inBar / barDur : 0,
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
 * are discarded rather than silently rescaled.
 */
export function withBpm(grid: Grid, bpm: number): Grid {
  return { ...grid, bpm, tempoSegments: [], source: 'manual' };
}

/** Grid with a new meter; tempo (beats per minute) and downbeat are kept. */
export function withMeter(grid: Grid, beatsPerBar: number, beatUnit: 2 | 4 | 8): Grid {
  return { ...grid, beatsPerBar, beatUnit, source: 'manual' };
}
