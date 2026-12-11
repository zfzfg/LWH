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
 * Wired load/construction boundaries (reject vs. repair, per boundary):
 *
 * - IPC project load (`tauri-backend.normalizeProject`, feeding open/save/
 *   package/recovery): projects arrive Rust-validated, so a failure here
 *   means the TS `?? 0` normalization defaults manufactured an invalid grid
 *   (or a Rust/TS mirror divergence). The project must still open, so the
 *   grid drops to `null` (the app's "no grid" state) with a `warn` log;
 *   every other field is kept. Repairing individual numbers (e.g. inventing
 *   a bpm) would silently place every bar line wrong.
 * - Detected grid analysis (`tauri-backend.normalizeGridAnalysis`, mirrored
 *   by `MockBackend.analyzeGrid`): an invalid result rejects the analysis
 *   promise. The store's analysis flow catches that, shows an error and
 *   leaves the current grid untouched — an invalid detected grid is never
 *   applied. `beatUnit` is normalized like in `normalizeProject` first, so
 *   a mirrored-divergence unit cannot slip through as a cast.
 * - Mock persistence (`MockBackend.saveProject`/`exportPackage`/
 *   `saveRecovery`): rejects with `invalidArgument`, mirroring Rust
 *   serialization validation on save. Seeded fixtures
 *   (`seedMockProjectFile`/`seedMockRecovery`) and the demo factory
 *   (`createDemoProject`) throw instead, so fixture rot is loud in tests
 *   and in the production browser demo. Grids restored from persisted demo
 *   recovery storage (user-writable `localStorage`) drop to `null` with a
 *   log line, like the IPC load path.
 *
 * Deliberately unwired: `grid-math` constructors guard their inputs
 * themselves (`withBpm`/`withSegmentBpm`/`scaleGridTempo` reject
 * non-finite/non-positive tempos, segment shifts clamp between neighbours
 * and recompute monotonic `startBar`s, `shiftGrid` moves all segments by
 * one delta) and the store's `applyGrid`/`gridFromAnalysis` only consume
 * grids from those constructors and the validated backends above.
 * `engineSetGrid` is a sink in both backends (Rust validates there; the
 * mock records what the store sent). Known gap: `withMeter` in
 * `grid-math` does not guard `beatsPerBar`/`beatUnit`; its only caller
 * passes a fixed option list, and `grid-math` is out of scope here.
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
