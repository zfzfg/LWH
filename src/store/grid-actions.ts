import type { Backend, GridAnalysis } from '@/lib/backend';
import { bpmFromTaps, withBpm } from '@/lib/grid/grid-math';
import { describeError, errorForLog } from '@/lib/errors';
import type { Grid } from '@/lib/project/types';
import { toast } from '@/components/ui/Toaster';
import { translate } from '@/i18n';
import { useProjectStore } from './projectStore';
import { useHistoryStore, type HistoryEntry } from './historyStore';

/** i18n label pairs for grid edits (complete menu texts, see HistoryEntry). */
export const GRID_HISTORY_LABELS = {
  bpm: { undo: 'history.undoBpm', redo: 'history.redoBpm' },
  meter: { undo: 'history.undoMeter', redo: 'history.redoMeter' },
  shift: { undo: 'history.undoShift', redo: 'history.redoShift' },
  downbeat: { undo: 'history.undoDownbeat', redo: 'history.redoDownbeat' },
  tempoFactor: { undo: 'history.undoTempoFactor', redo: 'history.redoTempoFactor' },
  tapTempo: { undo: 'history.undoTapTempo', redo: 'history.redoTapTempo' },
  lock: { undo: 'history.undoLock', redo: 'history.redoLock' },
  analysis: { undo: 'history.undoAnalysis', redo: 'history.redoAnalysis' },
} as const;

export type GridHistoryKind = keyof typeof GRID_HISTORY_LABELS;

/** Pushes the current grid to the playback engine (metronome source). */
export function syncGridToEngine(backend: Backend, grid: Grid | null): void {
  void backend.engineSetGrid(grid).catch((error: unknown) => {
    backend.log('warn', `engineSetGrid failed: ${errorForLog(error)}`);
  });
}

/**
 * Replaces the project grid, syncs the engine and records the edit on the
 * global history (plan D21). Returns `false` when the grid is locked.
 */
export function applyGrid(
  backend: Backend,
  next: Grid | null,
  kind: GridHistoryKind,
  options: { record?: boolean; force?: boolean } = {},
): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const prev = project.grid;
  if (prev?.locked && !options.force) return false;
  if (prev === next) return true;

  useProjectStore.getState().setGrid(next);
  syncGridToEngine(backend, next);

  if (options.record !== false) {
    const labels = GRID_HISTORY_LABELS[kind];
    const entry: HistoryEntry = {
      undoLabelKey: labels.undo,
      redoLabelKey: labels.redo,
      undo: () => {
        useProjectStore.getState().setGrid(prev);
        syncGridToEngine(backend, prev);
      },
      redo: () => {
        useProjectStore.getState().setGrid(next);
        syncGridToEngine(backend, next);
      },
    };
    useHistoryStore.getState().push(entry);
  }
  return true;
}

/** Applies a live (continuous) grid change without a history entry yet. */
export function applyGridLive(backend: Backend, next: Grid | null): void {
  useProjectStore.getState().setGrid(next);
  syncGridToEngine(backend, next);
}

/**
 * Records a history entry for a change that was already applied live
 * (scrubbing/nudging): undo returns to `prev`, redo goes to the then-current
 * grid captured via `redoGrid` (defaults to the grid at commit time).
 */
export function commitLiveGridEdit(
  backend: Backend,
  prev: Grid | null,
  kind: GridHistoryKind,
  redoGrid?: Grid | null,
): void {
  const current = redoGrid ?? useProjectStore.getState().project?.grid ?? null;
  const labels = GRID_HISTORY_LABELS[kind];
  useHistoryStore.getState().push({
    undoLabelKey: labels.undo,
    redoLabelKey: labels.redo,
    undo: () => {
      useProjectStore.getState().setGrid(prev);
      syncGridToEngine(backend, prev);
    },
    redo: () => {
      useProjectStore.getState().setGrid(current);
      syncGridToEngine(backend, current);
    },
  });
}

/** Mutates the existing grid (no-op without one or when locked). */
export function changeGrid(
  backend: Backend,
  mutate: (grid: Grid) => Grid,
  kind: GridHistoryKind,
): boolean {
  const grid = useProjectStore.getState().project?.grid;
  if (!grid || grid.locked) return false;
  return applyGrid(backend, mutate(grid), kind);
}

/** Converts an analysis result into a project grid. */
export function gridFromAnalysis(analysis: GridAnalysis): Grid {
  return {
    bpm: analysis.bpm,
    beatsPerBar: analysis.beatsPerBar,
    beatUnit: analysis.beatUnit as 2 | 4 | 8,
    firstDownbeatSec: analysis.firstDownbeatSec,
    source: 'analysis',
    locked: false,
    tempoSegments: analysis.tempoSegments,
  };
}

// ---------------------------------------------------------------------------
// Tap tempo (shared by the T key and the popover tap button)
// ---------------------------------------------------------------------------

interface TapState {
  times: number[];
  timer: ReturnType<typeof setTimeout> | null;
  backend: Backend | null;
  origin: Grid | null;
}

const tapState: TapState = { times: [], timer: null, backend: null, origin: null };

function flushTapTempo(): void {
  tapState.timer = null;
  const backend = tapState.backend;
  const bpm = bpmFromTaps(tapState.times);
  tapState.times = [];
  const origin = tapState.origin;
  tapState.origin = null;
  if (!backend || bpm === null || !origin) return;
  const grid = useProjectStore.getState().project?.grid;
  if (!grid || grid.locked) return;
  const next = withBpm(grid, Math.round(bpm * 100) / 100);
  // Undo returns to the grid before tapping started; redo applies the result.
  useProjectStore.getState().setGrid(next);
  syncGridToEngine(backend, next);
  const labels = GRID_HISTORY_LABELS.tapTempo;
  useHistoryStore.getState().push({
    undoLabelKey: labels.undo,
    redoLabelKey: labels.redo,
    undo: () => {
      useProjectStore.getState().setGrid(origin);
      syncGridToEngine(backend, origin);
    },
    redo: () => {
      useProjectStore.getState().setGrid(next);
      syncGridToEngine(backend, next);
    },
  });
  toast.success(
    translate('grid.tapTempoBpm', {
      bpm: new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bpm),
    }),
  );
}

/**
 * Registers one tap (T key or popover button). Applies the estimated tempo
 * after a short pause so a run of taps becomes one undoable edit.
 * Returns the current estimate for display.
 */
export function registerTap(backend: Backend): { count: number; bpm: number | null } {
  const now = performance.now();
  const last = tapState.times[tapState.times.length - 1];
  if (last === undefined || now - last > 2000) {
    tapState.times = [];
    tapState.origin = useProjectStore.getState().project?.grid ?? null;
  }
  tapState.times.push(now);
  if (tapState.times.length > 12) tapState.times = tapState.times.slice(-12);
  tapState.backend = backend;
  if (tapState.timer) clearTimeout(tapState.timer);
  tapState.timer = setTimeout(flushTapTempo, 700);
  return { count: tapState.times.length, bpm: bpmFromTaps(tapState.times) };
}

/** Error toast helper for grid operations (used by the analysis flow). */
export function toastGridError(backend: Backend, error: unknown): void {
  backend.log('error', `grid operation failed: ${errorForLog(error)}`);
  toast.error(describeError(error));
}
