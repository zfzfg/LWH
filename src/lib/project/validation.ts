import type { Grid } from './types';

/**
 * Validates the numeric invariants of `grid`, mirroring Rust `validate_grid`
 * (`crates/lwh-core/src/project.rs`): finite positive tempos, a valid meter,
 * and tempo segments in stored order with strictly increasing `startBar`
 * and `startSec`. The monotonic `startSec` rule keeps this side in agreement
 * with the Rust lookups, which follow the stored segment order instead of
 * sorting by `startBar`. Returns the first error message, or `null` when
 * the grid is valid. Error strings match the Rust messages.
 *
 * Note: no load path calls this yet — projects arriving over IPC were
 * already validated by Rust, and save goes through Rust serialization
 * validation. It guards tests and future TS-side loaders.
 */
export function validateGrid(grid: Grid): string | null {
  if (!Number.isFinite(grid.bpm) || grid.bpm <= 0) {
    return 'grid.bpm must be finite and positive';
  }
  if (grid.beatsPerBar < 1) {
    return 'grid.beatsPerBar must be at least 1';
  }
  const beatUnit: number = grid.beatUnit;
  if (beatUnit !== 2 && beatUnit !== 4 && beatUnit !== 8) {
    return `grid.beatUnit must be 2, 4 or 8 (got ${String(beatUnit)})`;
  }
  if (!Number.isFinite(grid.firstDownbeatSec)) {
    return 'grid.firstDownbeatSec must be finite';
  }
  const segments = grid.tempoSegments;
  if (segments.length > 0) {
    if (segments[0]?.startBar !== 0) {
      return 'first tempo segment must start at bar 0';
    }
    let prevBar: number | null = null;
    let prevSec: number | null = null;
    for (const seg of segments) {
      if (!Number.isFinite(seg.bpm) || seg.bpm <= 0) {
        return 'tempo segment bpm must be finite and positive';
      }
      if (!Number.isFinite(seg.startSec)) {
        return 'tempo segment startSec must be finite';
      }
      if (prevBar !== null && seg.startBar <= prevBar) {
        return 'tempo segments must have strictly increasing startBar';
      }
      if (prevSec !== null && seg.startSec <= prevSec) {
        return 'tempo segments must have strictly increasing startSec';
      }
      prevBar = seg.startBar;
      prevSec = seg.startSec;
    }
  }
  return null;
}
