import { barSeconds, type Grid } from '@/lib/project/types';

/** Seconds per beat unit (the unit `bpm` counts, plan D09). */
export function beatUnitSeconds(grid: Pick<Grid, 'bpm' | 'beatsPerBar' | 'beatUnit'>): number {
  return barSeconds(grid) / grid.beatsPerBar;
}

/** Position inside the constant grid at `sec` seconds. */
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
}

/** Musical position of `sec` in `grid`. */
export function positionAt(grid: Grid, sec: number): GridPosition {
  const unit = beatUnitSeconds(grid);
  const bar = barSeconds(grid);
  const rel = sec - grid.firstDownbeatSec;
  const barIndex = Math.floor(rel / bar);
  const inBar = rel - barIndex * bar;
  const beatIndex = Math.floor(inBar / unit);
  return {
    preRoll: rel < 0,
    barIndex,
    bar: Math.max(1, barIndex + 1),
    beat: beatIndex + 1,
    beatsPerBar: grid.beatsPerBar,
    beatPhase: ((inBar - beatIndex * unit) / unit + 1) % 1,
    barPhase: inBar / bar,
  };
}

/** Start time of the bar with 0-based index `barIndex` (may be negative). */
export function barIndexStartSec(grid: Grid, barIndex: number): number {
  return grid.firstDownbeatSec + barIndex * barSeconds(grid);
}

/** Nearest beat time to `sec` (beats extend backwards into the pre-roll). */
export function snapToBeat(grid: Grid, sec: number): number {
  const unit = beatUnitSeconds(grid);
  const rel = sec - grid.firstDownbeatSec;
  const k = Math.round(rel / unit);
  return grid.firstDownbeatSec + k * unit;
}

/** Nearest bar start to `sec`. */
export function snapToBar(grid: Grid, sec: number): number {
  const bar = barSeconds(grid);
  const rel = sec - grid.firstDownbeatSec;
  const k = Math.round(rel / bar);
  return grid.firstDownbeatSec + k * bar;
}

/**
 * Target of "previous bar": the start of the current bar, or the bar before
 * when already (nearly) at its start.
 */
export function previousBarSec(grid: Grid, sec: number): number {
  const bar = barSeconds(grid);
  const rel = sec - grid.firstDownbeatSec;
  const k = Math.floor(rel / bar);
  const currentStart = grid.firstDownbeatSec + k * bar;
  return sec > currentStart + 0.01 ? currentStart : currentStart - bar;
}

/** Target of "next bar": the start of the following bar. */
export function nextBarSec(grid: Grid, sec: number): number {
  const bar = barSeconds(grid);
  const rel = sec - grid.firstDownbeatSec;
  const k = Math.floor(rel / bar);
  return grid.firstDownbeatSec + (k + 1) * bar;
}

/** Grid shifted by `deltaSec` (downbeat clamped into `[0, maxSec]`). */
export function shiftGrid(grid: Grid, deltaSec: number, maxSec = Number.POSITIVE_INFINITY): Grid {
  const first = Math.min(maxSec, Math.max(0, grid.firstDownbeatSec + deltaSec));
  return { ...grid, firstDownbeatSec: first, source: 'manual' };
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

/** Grid with a new tempo; the downbeat position is kept. */
export function withBpm(grid: Grid, bpm: number): Grid {
  return { ...grid, bpm, source: 'manual' };
}

/** Grid with a new meter; tempo (beats per minute) and downbeat are kept. */
export function withMeter(grid: Grid, beatsPerBar: number, beatUnit: 2 | 4 | 8): Grid {
  return { ...grid, beatsPerBar, beatUnit, source: 'manual' };
}
