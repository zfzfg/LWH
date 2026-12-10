import type { Backend, GridAnalysis } from '@/lib/backend';
import { bpmFromTaps, totalBarsFor, withBpm, withSegmentBpm } from '@/lib/grid/grid-math';
import { describeError, errorForLog } from '@/lib/errors';
import type { Grid, OrphanedLyric, Project, Section } from '@/lib/project/types';
import { requantizeSections } from '@/lib/structure/section-ops';
import { toast } from '@/components/ui/Toaster';
import { translate } from '@/i18n';
import { restoreSectionsKeepingText, useProjectStore } from './projectStore';
import { useHistoryStore, type HistoryEntry } from './historyStore';

/** i18n label pairs for grid edits (complete menu texts, see HistoryEntry). */
export const GRID_HISTORY_LABELS = {
  bpm: { undo: 'history.undoBpm', redo: 'history.redoBpm' },
  meter: { undo: 'history.undoMeter', redo: 'history.redoMeter' },
  shift: { undo: 'history.undoShift', redo: 'history.redoShift' },
  downbeat: { undo: 'history.undoDownbeat', redo: 'history.redoDownbeat' },
  tempoFactor: { undo: 'history.undoTempoFactor', redo: 'history.redoTempoFactor' },
  tapTempo: { undo: 'history.undoTapTempo', redo: 'history.redoTapTempo' },
  segmentReset: { undo: 'history.undoSegmentReset', redo: 'history.redoSegmentReset' },
  constantTempo: { undo: 'history.undoConstantTempo', redo: 'history.redoConstantTempo' },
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

/** Sections + orphaned lyrics, captured around a grid edit (S06c). */
interface SectionsState {
  sections: Section[];
  orphanedLyrics: OrphanedLyric[];
}

function sectionsStateOf(project: Project): SectionsState {
  return { sections: project.sections, orphanedLyrics: project.orphanedLyrics };
}

/**
 * Sections re-anchored in time for a grid change (S06c): boundaries keep
 * their place in the audio and the partition ends with the audio under the
 * new grid. Lyrics of sections squeezed out at the end move to the orphaned
 * lyrics. `null` when nothing changes (or there is no grid on either side).
 */
function fitSectionsToGrid(
  project: Project,
  origin: SectionsState,
  fromGrid: Grid | null,
  toGrid: Grid | null,
): SectionsState | null {
  if (!fromGrid || !toGrid || sameBarTiming(fromGrid, toGrid)) return null;
  const result = requantizeSections(
    origin.sections,
    fromGrid,
    toGrid,
    totalBarsFor(toGrid, project.audio.durationSec),
  );
  if (!result) return null;
  const removedAt = new Date().toISOString();
  const orphaned = result.removed
    .filter((section) => section.lyrics.trim().length > 0)
    .map((section) => ({ fromSectionName: section.name, text: section.lyrics, removedAt }));
  return {
    sections: result.sections,
    orphanedLyrics:
      orphaned.length > 0 ? [...origin.orphanedLyrics, ...orphaned] : origin.orphanedLyrics,
  };
}

/** True when both grids put every bar line at the same time (e.g. lock toggles). */
function sameBarTiming(a: Grid, b: Grid): boolean {
  return (
    a.bpm === b.bpm &&
    a.beatsPerBar === b.beatsPerBar &&
    a.firstDownbeatSec === b.firstDownbeatSec &&
    JSON.stringify(a.tempoSegments) === JSON.stringify(b.tempoSegments)
  );
}

function restoreSections(state: SectionsState, markDirty = true): void {
  useProjectStore.getState().setSections(state.sections, state.orphanedLyrics, { markDirty });
}

/** Undo/redo: restore sections but keep text typed since (S07). */
function restoreSectionsFromHistory(state: SectionsState, expected: SectionsState): void {
  restoreSectionsKeepingText(state.sections, state.orphanedLyrics, expected.sections);
}

/**
 * Replaces the project grid, syncs the engine and records the edit on the
 * global history (plan D21). Sections follow the music (S06c, see
 * {@link fitSectionsToGrid}); undo restores grid and sections together.
 * Returns `false` when the grid is locked.
 */
export function applyGrid(
  backend: Backend,
  next: Grid | null,
  kind: GridHistoryKind,
  options: { record?: boolean; force?: boolean; markDirty?: boolean } = {},
): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const prev = project.grid;
  if (prev?.locked && !options.force) return false;
  if (prev === next) return true;

  const markDirty = options.markDirty !== false;
  const sectionsBefore = sectionsStateOf(project);
  const sectionsAfter = fitSectionsToGrid(project, sectionsBefore, prev, next);
  useProjectStore.getState().setGrid(next, { markDirty });
  if (sectionsAfter) restoreSections(sectionsAfter, markDirty);
  syncGridToEngine(backend, next);

  if (options.record !== false) {
    const labels = GRID_HISTORY_LABELS[kind];
    const entry: HistoryEntry = {
      undoLabelKey: labels.undo,
      redoLabelKey: labels.redo,
      undo: () => {
        useProjectStore.getState().setGrid(prev);
        if (sectionsAfter) restoreSectionsFromHistory(sectionsBefore, sectionsAfter);
        syncGridToEngine(backend, prev);
      },
      redo: () => {
        useProjectStore.getState().setGrid(next);
        if (sectionsAfter) restoreSectionsFromHistory(sectionsAfter, sectionsBefore);
        syncGridToEngine(backend, next);
      },
    };
    useHistoryStore.getState().push(entry);
  }
  return true;
}

/**
 * Grid + sections at the start of a live edit run (S06c): every live step
 * re-anchors the *original* sections, so scrubbing back and forth never
 * accumulates rounding; `commitLiveGridEdit` records and clears it. A run
 * counts as interrupted (fresh origin) when another project is open or the
 * grid was changed by anything but the run itself (`lastGrid`).
 */
let liveOrigin: {
  projectId: string;
  grid: Grid | null;
  sections: SectionsState;
  lastGrid: Grid | null;
} | null = null;

function currentLiveOrigin(project: Project): typeof liveOrigin {
  return liveOrigin?.projectId === project.id && liveOrigin.lastGrid === project.grid
    ? liveOrigin
    : null;
}

/** Applies a live (continuous) grid change without a history entry yet. */
export function applyGridLive(backend: Backend, next: Grid | null): void {
  const project = useProjectStore.getState().project;
  if (!project) return;
  const origin = currentLiveOrigin(project) ?? {
    projectId: project.id,
    grid: project.grid,
    sections: sectionsStateOf(project),
    lastGrid: project.grid,
  };
  origin.lastGrid = next;
  liveOrigin = origin;
  useProjectStore.getState().setGrid(next);
  const target = fitSectionsToGrid(project, origin.sections, origin.grid, next) ?? origin.sections;
  // Only touch sections when they differ (no store churn on pure offset nudges).
  if (target.sections !== project.sections) restoreSections(target);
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
  const project = useProjectStore.getState().project;
  const current = redoGrid ?? project?.grid ?? null;
  const origin = project ? currentLiveOrigin(project) : null;
  const sectionsBefore = origin?.sections ?? null;
  const sectionsAfter = project && sectionsBefore ? sectionsStateOf(project) : null;
  liveOrigin = null;
  const labels = GRID_HISTORY_LABELS[kind];
  useHistoryStore.getState().push({
    undoLabelKey: labels.undo,
    redoLabelKey: labels.redo,
    undo: () => {
      useProjectStore.getState().setGrid(prev);
      if (sectionsBefore && sectionsAfter) {
        restoreSectionsFromHistory(sectionsBefore, sectionsAfter);
      }
      syncGridToEngine(backend, prev);
    },
    redo: () => {
      useProjectStore.getState().setGrid(current);
      if (sectionsAfter && sectionsBefore) {
        restoreSectionsFromHistory(sectionsAfter, sectionsBefore);
      }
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
// Tap tempo (shared by the T key, GridPopover and TempoSegmentPopover)
// ---------------------------------------------------------------------------

export interface TapFeedback {
  count: number;
  bpm: number | null;
  segmentIndex: number | null;
}

interface TapState {
  times: number[];
  timer: ReturnType<typeof setTimeout> | null;
  backend: Backend | null;
  origin: Grid | null;
  segmentIndex: number | null;
}

const tapState: TapState = {
  times: [],
  timer: null,
  backend: null,
  origin: null,
  segmentIndex: null,
};

let activeTapSegment: number | null = null;
const tapListeners = new Set<(info: TapFeedback) => void>();

function notifyTapListeners(info: TapFeedback): void {
  for (const listener of tapListeners) listener(info);
}

/** Tracks which tempo segment popover currently owns the `T` tap shortcut. */
export function setActiveTapSegment(segmentIndex: number | null): void {
  activeTapSegment = segmentIndex;
}

/** Returns the currently open tempo segment popover index, if any. */
export function getActiveTapSegment(): number | null {
  return activeTapSegment;
}

/** Subscribes to tap-tempo feedback (count & estimate) across popovers. */
export function subscribeTapInfo(listener: (info: TapFeedback) => void): () => void {
  tapListeners.add(listener);
  return () => {
    tapListeners.delete(listener);
  };
}

function flushTapTempo(): void {
  tapState.timer = null;
  const backend = tapState.backend;
  const bpm = bpmFromTaps(tapState.times);
  tapState.times = [];
  const origin = tapState.origin;
  const segmentIndex = tapState.segmentIndex;
  tapState.origin = null;
  tapState.segmentIndex = null;
  if (!backend || bpm === null || !origin) return;
  const grid = useProjectStore.getState().project?.grid;
  if (!grid || grid.locked) return;
  const rounded = Math.round(bpm * 100) / 100;
  const next =
    segmentIndex !== null && grid.tempoSegments.length > 1
      ? withSegmentBpm(grid, segmentIndex, rounded)
      : withBpm(grid, rounded);
  // Undo returns to the grid before tapping started; redo applies the result.
  const project = useProjectStore.getState().project;
  const sectionsBefore = project ? sectionsStateOf(project) : null;
  const sectionsAfter =
    project && sectionsBefore ? fitSectionsToGrid(project, sectionsBefore, grid, next) : null;
  useProjectStore.getState().setGrid(next);
  if (sectionsAfter) restoreSections(sectionsAfter);
  syncGridToEngine(backend, next);
  const labels = GRID_HISTORY_LABELS.tapTempo;
  useHistoryStore.getState().push({
    undoLabelKey: labels.undo,
    redoLabelKey: labels.redo,
    undo: () => {
      useProjectStore.getState().setGrid(origin);
      if (sectionsAfter && sectionsBefore) {
        restoreSectionsFromHistory(sectionsBefore, sectionsAfter);
      }
      syncGridToEngine(backend, origin);
    },
    redo: () => {
      useProjectStore.getState().setGrid(next);
      if (sectionsAfter && sectionsBefore) {
        restoreSectionsFromHistory(sectionsAfter, sectionsBefore);
      }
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
 * When `segmentIndex` is provided (or a segment popover is active), only that
 * segment's BPM is updated without discarding the tempo map (S08c).
 */
export function registerTap(
  backend: Backend,
  segmentIndex?: number | null,
): { count: number; bpm: number | null } {
  const now = performance.now();
  const resolvedTarget = segmentIndex !== undefined ? segmentIndex : activeTapSegment;
  const last = tapState.times[tapState.times.length - 1];
  if (last === undefined || now - last > 2000 || tapState.segmentIndex !== resolvedTarget) {
    tapState.times = [];
    tapState.origin = useProjectStore.getState().project?.grid ?? null;
    tapState.segmentIndex = resolvedTarget;
  }
  tapState.times.push(now);
  if (tapState.times.length > 12) tapState.times = tapState.times.slice(-12);
  tapState.backend = backend;
  if (tapState.timer) clearTimeout(tapState.timer);
  tapState.timer = setTimeout(flushTapTempo, 700);
  const estimate = { count: tapState.times.length, bpm: bpmFromTaps(tapState.times) };
  notifyTapListeners({ ...estimate, segmentIndex: tapState.segmentIndex });
  return estimate;
}

// ---------------------------------------------------------------------------
// Cross-component signal to open a segment popover from GridPopover (S08c)
// ---------------------------------------------------------------------------

const openSegmentListeners = new Set<(segmentIndex: number) => void>();

export function requestOpenTempoSegment(segmentIndex: number): void {
  for (const listener of openSegmentListeners) listener(segmentIndex);
}

export function subscribeOpenTempoSegment(listener: (segmentIndex: number) => void): () => void {
  openSegmentListeners.add(listener);
  return () => {
    openSegmentListeners.delete(listener);
  };
}

/** Error toast helper for grid operations (used by the analysis flow). */
export function toastGridError(backend: Backend, error: unknown): void {
  backend.log('error', `grid operation failed: ${errorForLog(error)}`);
  toast.error(describeError(error));
}
