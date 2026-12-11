import { create } from 'zustand';
import { toast } from '@/components/ui/Toaster';
import { i18n, translate } from '@/i18n';
import { AudioClock, type FrameAnimator, type PositionListener } from '@/lib/audio/audio-clock';
import { fileNameFromPath } from '@/lib/audio/formats';
import type {
  AnalysisProgress,
  Backend,
  GridAnalysis,
  ImportProgress,
  LoopRange,
  PeakLevelInfo,
  PeakPyramidInfo,
  PlaybackState,
  PlaybackStatus,
  StructureAnalysis,
} from '@/lib/backend';
import { describeError, errorForLog, isCommandError } from '@/lib/errors';
import {
  createProjectFromAudioImport,
  type Project,
  type Section,
  type SongLanguage,
} from '@/lib/project/types';
import { defaultSectionName, makeEmptySection } from '@/lib/structure/section-ops';
import { useEditorUiStore } from './editorUiStore';
import { useHistoryStore } from './historyStore';
import { applyGrid, gridFromAnalysis, syncGridToEngine } from './grid-actions';
import { restoreSectionsKeepingText, useProjectStore } from './projectStore';
import { useSettingsStore } from './settingsStore';

export type ImportPhase = 'idle' | 'loading' | 'error';

export type AnalysisPhase = 'idle' | 'running' | 'error';

/** Outcome of {@link analyzeBeat}. */
export type AnalyzeOutcome = 'done' | 'cancelled' | 'needsConfirmation' | 'error' | 'busy';

export interface ImportErrorInfo {
  code: string;
  message: string;
  fileName: string;
}

interface AudioState {
  importStatus: ImportPhase;
  importFileName: string | null;
  importProgress: ImportProgress | null;
  importError: ImportErrorInfo | null;
  liveAnnouncement: string;
  draggingFiles: boolean;

  peaksInfo: PeakPyramidInfo | null;
  overviewPeaks: Int16Array | null;

  playbackState: PlaybackState;
  durationSec: number;
  loop: LoopRange;
  followPlayhead: boolean;
  followPausedByScroll: boolean;

  analysisStatus: AnalysisPhase;
  analysisProgress: AnalysisProgress | null;
  analysis: GridAnalysis | null;
  /** Structure analysis phase (S06), separate from the grid phase. */
  structureStatus: AnalysisPhase;
  structureProgress: AnalysisProgress | null;
  structureResult: StructureAnalysis | null;
  /** Vocal-space strip visibility (View menu toggle, S06). */
  showVocalSpace: boolean;
  metronomeEnabled: boolean;
  metronomeVolume: number;

  applyPlaybackStatus: (status: PlaybackStatus) => void;
  setDraggingFiles: (dragging: boolean) => void;
  clearImportError: () => void;
  setFollowPlayhead: (enabled: boolean) => void;
  pauseFollowByScroll: () => void;
  resumeFollowPlayhead: () => void;
}

const DEFAULT_LOOP: LoopRange = { startSec: 0, endSec: 0, enabled: false };

/** Central frontend playback clock and rAF coordinator (plan S04, §3.7 rule 11). */
export const audioClock = new AudioClock();

let activeImportId = 0;
let activeAnalysisId = 0;
let activeStructureId = 0;
let peakCacheEpoch = 0;
const peakLevelCache = new Map<number, Int16Array>();
const peakLevelPending = new Map<number, Promise<Int16Array | null>>();
const peakCacheListeners = new Set<() => void>();

function clearPeakCache(): void {
  peakCacheEpoch++;
  peakLevelCache.clear();
  peakLevelPending.clear();
}

function seedPeakCache(level: number, data: Int16Array | null): void {
  if (level >= 0 && data) {
    peakLevelCache.set(level, data);
  }
}

function notifyPeakCache(): void {
  for (const listener of peakCacheListeners) {
    listener();
  }
}

/** Returns cached packed `i16` `[min, max, rms]` triples for `level`, if already loaded. */
export function getCachedPeakLevel(level: number): Int16Array | undefined {
  return peakLevelCache.get(level);
}

/** Subscribes to background peak-pyramid level loads for canvas redraws. */
export function subscribePeakCache(listener: () => void): () => void {
  peakCacheListeners.add(listener);
  return () => {
    peakCacheListeners.delete(listener);
  };
}

/**
 * Requests `level` from the backend if not yet cached, deduplicating in-flight
 * calls and notifying canvas subscribers once loaded.
 */
export async function ensurePeakLevel(backend: Backend, level: number): Promise<Int16Array | null> {
  const existing = peakLevelCache.get(level);
  if (existing) return existing;
  const pending = peakLevelPending.get(level);
  if (pending) return pending;

  const epoch = peakCacheEpoch;
  const promise = backend
    .getAudioPeaks(level)
    .then((data) => {
      if (epoch !== peakCacheEpoch) return null;
      peakLevelCache.set(level, data);
      notifyPeakCache();
      return data;
    })
    .catch((error: unknown) => {
      if (epoch === peakCacheEpoch) {
        backend.log('warn', `failed to load peak level ${String(level)}: ${errorForLog(error)}`);
      }
      return null;
    })
    .finally(() => {
      peakLevelPending.delete(level);
    });

  peakLevelPending.set(level, promise);
  return promise;
}

/** Latest interpolated playback position in seconds without subscribing to React re-renders. */
export function getPlaybackPosition(): number {
  return audioClock.position();
}

/** Subscribes to central rAF / seek / status position updates without React re-renders. */
export function subscribePlaybackPosition(listener: PositionListener): () => void {
  return audioClock.subscribe(listener);
}

/** Registers a transient animation callback on the central rAF loop. */
export function startCentralAnimation(animator: FrameAnimator): () => void {
  return audioClock.startAnimation(animator);
}

/**
 * Invalidates grid/structure analyses of the previous project (S06c): a
 * result still in flight must never be applied to a newly opened project.
 * The backend analysis is cancelled when one is running.
 */
function invalidateRunningAnalyses(backend: Backend): void {
  const { analysisStatus, structureStatus } = useAudioStore.getState();
  activeAnalysisId++;
  activeStructureId++;
  if (analysisStatus === 'running' || structureStatus === 'running') {
    void backend.cancelAnalysis().catch((error: unknown) => {
      backend.log('warn', `cancel analysis ignored error: ${errorForLog(error)}`);
    });
  }
}

function defaultSongLanguage(): SongLanguage {
  return i18n.language.toLowerCase().startsWith('de') ? 'de' : 'en';
}

export const useAudioStore = create<AudioState>((set, get) => ({
  importStatus: 'idle',
  importFileName: null,
  importProgress: null,
  importError: null,
  liveAnnouncement: '',
  draggingFiles: false,

  peaksInfo: null,
  overviewPeaks: null,

  playbackState: 'stopped',
  durationSec: 0,
  loop: DEFAULT_LOOP,
  followPlayhead: true,
  followPausedByScroll: false,

  analysisStatus: 'idle',
  analysisProgress: null,
  analysis: null,
  structureStatus: 'idle',
  structureProgress: null,
  structureResult: null,
  showVocalSpace: true,
  metronomeEnabled: false,
  metronomeVolume: 0.7,

  applyPlaybackStatus: (status) => {
    audioClock.applyStatus(status);
    const prev = get();
    const startedPlaying = prev.playbackState !== 'playing' && status.state === 'playing';
    if (
      status.state !== prev.playbackState ||
      status.durationSec !== prev.durationSec ||
      status.loop.enabled !== prev.loop.enabled ||
      status.loop.startSec !== prev.loop.startSec ||
      status.loop.endSec !== prev.loop.endSec ||
      (startedPlaying && prev.followPausedByScroll)
    ) {
      set({
        playbackState: status.state,
        durationSec: status.durationSec,
        loop: status.loop,
        ...(startedPlaying ? { followPausedByScroll: false } : {}),
      });
    }
  },

  setDraggingFiles: (dragging) => {
    if (get().draggingFiles !== dragging) {
      set({ draggingFiles: dragging });
    }
  },

  clearImportError: () => {
    set({ importStatus: 'idle', importError: null, importFileName: null, importProgress: null });
  },

  setFollowPlayhead: (enabled) => {
    set({ followPlayhead: enabled, followPausedByScroll: false });
  },

  pauseFollowByScroll: () => {
    const s = get();
    if (s.followPlayhead && !s.followPausedByScroll) {
      set({ followPausedByScroll: true });
    }
  },

  resumeFollowPlayhead: () => {
    if (get().followPausedByScroll) {
      set({ followPausedByScroll: false });
    }
  },
}));

/** Updates the playhead optimistically without waiting for IPC (used during scrubbing). */
export function seekAudioPreview(positionSec: number): number {
  const duration = useAudioStore.getState().durationSec;
  const clamped = Math.min(Math.max(0, Number.isFinite(positionSec) ? positionSec : 0), duration);
  audioClock.seek(clamped);
  useAudioStore.getState().resumeFollowPlayhead();
  return clamped;
}

/** Seeks optimistically in `AudioClock` and dispatches `playbackSeek` to the backend. */
export async function seekAudio(backend: Backend, positionSec: number): Promise<void> {
  const clamped = seekAudioPreview(positionSec);
  try {
    await backend.playbackSeek(clamped);
  } catch (error) {
    backend.log('error', `seek failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

/** Seeks to `positionSec` and starts playback (explicit „Ab hier abspielen“, S07). */
export async function playFrom(backend: Backend, positionSec: number): Promise<void> {
  await seekAudio(backend, positionSec);
  if (useAudioStore.getState().playbackState === 'playing') return;
  try {
    await backend.playbackPlay();
  } catch (error) {
    backend.log('error', `play failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

/**
 * Starts playback – with the count-in when it is switched on and a grid
 * exists (S08) – or pauses. Shared by Play/Pause, the transport and the
 * stage window.
 */
export async function togglePlayback(backend: Backend): Promise<void> {
  const state = useAudioStore.getState();
  if (state.playbackState === 'stopped') return;
  try {
    if (state.playbackState === 'playing') {
      await backend.playbackPause();
      return;
    }
    state.resumeFollowPlayhead();
    const { countInEnabled, countInBars } = useSettingsStore.getState().settings;
    const hasGrid = useProjectStore.getState().project?.grid != null;
    await (countInEnabled && hasGrid
      ? backend.playbackPlayCountIn(countInBars)
      : backend.playbackPlay());
  } catch (error) {
    backend.log('error', `playback toggle failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

/** Updates loop UI state and `AudioClock` immediately without sending IPC yet (used while dragging). */
export function previewLoopRange(loopRange: LoopRange): void {
  audioClock.setLoop(loopRange);
  useAudioStore.setState({ loop: loopRange });
}

/** Updates loop range in UI, clock, and audio engine. */
export async function setLoopRange(backend: Backend, loopRange: LoopRange): Promise<void> {
  previewLoopRange(loopRange);
  try {
    await backend.playbackSetLoop(loopRange);
  } catch (error) {
    backend.log('error', `set loop failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

/** Toggles loop on/off while preserving the configured loop boundaries. */
export async function toggleLoop(backend: Backend): Promise<void> {
  const { loop, durationSec } = useAudioStore.getState();
  if (durationSec <= 0) return;
  const validBounds = loop.endSec > loop.startSec;
  const next: LoopRange = loop.enabled
    ? { ...loop, enabled: false }
    : validBounds
      ? { ...loop, enabled: true }
      : { startSec: 0, endSec: durationSec, enabled: true };
  await setLoopRange(backend, next);
}

/**
 * Jumps to the loop start when looping is active (or back to 0:00 if already
 * near loop start or when loop is off).
 */
export async function jumpToStart(backend: Backend): Promise<void> {
  const { loop, durationSec } = useAudioStore.getState();
  if (durationSec <= 0) return;
  const pos = getPlaybackPosition();
  const hasLoopStart = loop.enabled && loop.endSec > loop.startSec && loop.startSec > 0;
  const target = hasLoopStart && Math.abs(pos - loop.startSec) > 0.25 ? loop.startSec : 0;
  await seekAudio(backend, target);
}

/** Jumps to the end of the track. */
export async function jumpToEnd(backend: Backend): Promise<void> {
  const { durationSec } = useAudioStore.getState();
  if (durationSec <= 0) return;
  await seekAudio(backend, durationSec);
}

/**
 * Runs grid analysis for the imported audio and applies the result as an
 * undoable edit. When the current grid was edited manually, the caller must
 * confirm first (data-loss risk, plan §3.2) — returns `needsConfirmation`
 * unless `options.force` is set.
 */
export async function analyzeBeat(
  backend: Backend,
  options: { force?: boolean } = {},
): Promise<AnalyzeOutcome> {
  const state = useAudioStore.getState();
  if (state.analysisStatus === 'running') return 'busy';
  const project = useProjectStore.getState().project;
  if (!project) return 'error';
  if ((project.grid?.source === 'manual' || project.grid?.locked) && !options.force) {
    return 'needsConfirmation';
  }

  const analysisId = ++activeAnalysisId;
  useAudioStore.setState({
    analysisStatus: 'running',
    analysisProgress: { stage: 'computingFeatures', percent: 0 },
    liveAnnouncement: translate('grid.analyzingLive'),
  });

  try {
    const result = await backend.analyzeGrid((progress) => {
      if (analysisId === activeAnalysisId) {
        useAudioStore.setState({ analysisProgress: progress });
      }
    });
    if (analysisId !== activeAnalysisId) return 'cancelled';

    const initialAnalysis = project.grid === null && !options.force;
    useAudioStore.setState({ analysisStatus: 'idle', analysisProgress: null, analysis: result });
    const applied = applyGrid(backend, gridFromAnalysis(result), 'analysis', {
      force: options.force ?? false,
      markDirty: !initialAnalysis,
    });
    if (applied) {
      useAudioStore.setState({
        liveAnnouncement: translate('grid.analysisDoneLive', {
          bpm: result.bpm,
          meter: `${String(result.beatsPerBar)}/${String(result.beatUnit)}`,
        }),
      });
      // Structure follows the grid automatically (S06); a manually edited
      // structure is left untouched (`needsConfirmation` is ignored here).
      if (useAudioStore.getState().structureStatus !== 'running') {
        void analyzeStructureFlow(backend, { markDirty: !initialAnalysis });
      }
    }
    return applied ? 'done' : 'cancelled';
  } catch (error) {
    if (analysisId !== activeAnalysisId) return 'cancelled';
    useAudioStore.setState({ analysisStatus: 'idle', analysisProgress: null });
    if (isCommandError(error) && error.code === 'cancelled') {
      useAudioStore.setState({ liveAnnouncement: translate('grid.analysisCancelledLive') });
      return 'cancelled';
    }
    backend.log('error', `grid analysis failed: ${errorForLog(error)}`);
    useAudioStore.setState({ analysisStatus: 'error' });
    toast.error(describeError(error));
    return 'error';
  }
}

/** Cancels the running grid analysis, if any. */
export function cancelBeatAnalysis(backend: Backend): void {
  activeAnalysisId++;
  useAudioStore.setState({
    analysisStatus: 'idle',
    analysisProgress: null,
    liveAnnouncement: translate('grid.analysisCancelledLive'),
  });
  void backend.cancelAnalysis().catch((error: unknown) => {
    backend.log('warn', `cancel analysis ignored error: ${errorForLog(error)}`);
  });
}

/**
 * Builds project sections from a structure analysis (S06): automatic names
 * by kind occurrence; lyrics/timing/bars-per-line of an existing section
 * starting at the same bar are carried over so re-analysis never discards
 * text silently.
 */
export function sectionsFromStructureAnalysis(
  result: StructureAnalysis,
  existing: readonly Section[],
): Section[] {
  const built: Section[] = [];
  for (const detected of result.sections) {
    const occurrence = built.filter((s) => s.kind === detected.kind).length + 1;
    const name = defaultSectionName(detected.kind, occurrence);
    const prior = existing.find((s) => s.startBar === detected.startBar);
    const section = makeEmptySection(detected.kind, detected.startBar, detected.barCount, name);
    if (prior) {
      section.id = prior.id;
      section.lyrics = prior.lyrics;
      section.timing = prior.timing.map((t) => ({ ...t }));
      section.barsPerLine = prior.barsPerLine;
    }
    built.push(section);
  }
  return built;
}

/**
 * Applies a structure analysis as one undoable edit (plan D21/S06). The
 * previous sections, orphaned lyrics and the manually-edited flag are
 * restored by undo; applying clears the manually-edited flag.
 */
export function applyStructureAnalysis(
  result: StructureAnalysis,
  options: { record?: boolean; markDirty?: boolean } = {},
): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const before = {
    sections: project.sections,
    orphanedLyrics: project.orphanedLyrics,
    manuallyEdited: useProjectStore.getState().sectionsManuallyEdited,
    structureResult: useAudioStore.getState().structureResult,
  };
  const nextSections = sectionsFromStructureAnalysis(result, project.sections);
  // Text of sections without a counterpart in the new structure is kept as
  // orphaned lyrics (S07) instead of disappearing with the old section.
  const keptIds = new Set(nextSections.map((s) => s.id));
  const removedAt = new Date().toISOString();
  const nextOrphans = [
    ...project.orphanedLyrics,
    ...project.sections
      .filter((s) => !keptIds.has(s.id) && s.lyrics.trim() !== '')
      .map((s) => ({ fromSectionName: s.name, text: s.lyrics, removedAt })),
  ];
  useProjectStore
    .getState()
    .setSections(nextSections, nextOrphans, { markDirty: options.markDirty !== false });
  useProjectStore.getState().setSectionsManuallyEdited(false);
  useAudioStore.setState({ structureResult: result });
  useProjectStore.getState().flashSection(nextSections[0]?.id ?? null);

  if (options.record !== false) {
    useHistoryStore.getState().push({
      undoLabelKey: 'history.undoStructureAnalysis',
      redoLabelKey: 'history.redoStructureAnalysis',
      undo: () => {
        restoreSectionsKeepingText(before.sections, before.orphanedLyrics, nextSections);
        useProjectStore.getState().setSectionsManuallyEdited(before.manuallyEdited);
        // Vocal space and key belong to the analysis being undone (S06c).
        useAudioStore.setState({ structureResult: before.structureResult });
      },
      redo: () => {
        restoreSectionsKeepingText(nextSections, nextOrphans, before.sections);
        useProjectStore.getState().setSectionsManuallyEdited(false);
        useAudioStore.setState({ structureResult: result });
      },
    });
  }
  return true;
}

/**
 * Runs structure analysis under the current grid and applies the result as
 * an undoable edit. When the structure was edited manually, the caller must
 * confirm first (plan S06) — returns `needsConfirmation` unless forced.
 */
export async function analyzeStructureFlow(
  backend: Backend,
  options: { force?: boolean; markDirty?: boolean } = {},
): Promise<AnalyzeOutcome> {
  if (useAudioStore.getState().structureStatus === 'running') return 'busy';
  const project = useProjectStore.getState().project;
  if (!project?.grid) return 'error';
  if (useProjectStore.getState().sectionsManuallyEdited && !options.force) {
    return 'needsConfirmation';
  }
  const structureId = ++activeStructureId;
  useAudioStore.setState({
    structureStatus: 'running',
    structureProgress: { stage: 'detectingSections', percent: 0 },
    liveAnnouncement: translate('structureUi.analyzingLive'),
  });
  try {
    const result = await backend.analyzeStructure(project.grid, (progress) => {
      if (structureId === activeStructureId) {
        useAudioStore.setState({ structureProgress: progress });
      }
    });
    if (structureId !== activeStructureId) return 'cancelled';
    useAudioStore.setState({ structureStatus: 'idle', structureProgress: null });
    const applied = applyStructureAnalysis(result, {
      ...(options.markDirty !== undefined ? { markDirty: options.markDirty } : {}),
    });
    if (applied) {
      useAudioStore.setState({
        liveAnnouncement: translate('structureUi.analysisDoneLive', {
          count: result.sections.length,
        }),
      });
    }
    return applied ? 'done' : 'cancelled';
  } catch (error) {
    if (structureId !== activeStructureId) return 'cancelled';
    useAudioStore.setState({ structureStatus: 'idle', structureProgress: null });
    if (isCommandError(error) && error.code === 'cancelled') {
      useAudioStore.setState({
        liveAnnouncement: translate('structureUi.analysisCancelledLive'),
      });
      return 'cancelled';
    }
    backend.log('error', `structure analysis failed: ${errorForLog(error)}`);
    useAudioStore.setState({ structureStatus: 'error' });
    toast.error(describeError(error));
    return 'error';
  }
}

/** Cancels the running structure analysis, if any. */
export function cancelStructureAnalysis(backend: Backend): void {
  activeStructureId++;
  useAudioStore.setState({
    structureStatus: 'idle',
    structureProgress: null,
    liveAnnouncement: translate('structureUi.analysisCancelledLive'),
  });
  void backend.cancelAnalysis().catch((error: unknown) => {
    backend.log('warn', `cancel structure analysis ignored error: ${errorForLog(error)}`);
  });
}

/** Sets metronome on/off and volume (`0..=1`) in store and engine. */
export function setMetronome(backend: Backend, enabled: boolean, volume: number): void {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0.7));
  useAudioStore.setState({ metronomeEnabled: enabled, metronomeVolume: clamped });
  void backend.engineSetMetronome({ enabled, volume: clamped }).catch((error: unknown) => {
    backend.log('error', `set metronome failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  });
}

/** Toggles the metronome (Transport `K` key / button). */
export function toggleMetronome(backend: Backend): void {
  const s = useAudioStore.getState();
  setMetronome(backend, !s.metronomeEnabled, s.metronomeVolume);
}

/** Imports an audio beat from `path`, updates peak pyramid metadata, and opens the new project. */
export async function importBeatFromPath(backend: Backend, path: string): Promise<boolean> {
  const importId = ++activeImportId;
  const fileName = fileNameFromPath(path);

  useAudioStore.setState({
    importStatus: 'loading',
    importFileName: fileName,
    importProgress: { stage: 'hashing', percent: 0 },
    importError: null,
    liveAnnouncement: translate('import.startedLive', { file: fileName }),
  });

  try {
    const result = await backend.importAudio(path, (progress) => {
      if (importId === activeImportId) {
        useAudioStore.setState({ importProgress: progress });
      }
    });

    if (importId !== activeImportId) return false;

    const coarsestLevel = result.peaks.levels.length - 1;
    const overviewPeaks = coarsestLevel >= 0 ? await backend.getAudioPeaks(coarsestLevel) : null;

    if (importId !== activeImportId) return false;

    const project = createProjectFromAudioImport(result, defaultSongLanguage());
    invalidateRunningAnalyses(backend);
    clearPeakCache();
    seedPeakCache(coarsestLevel, overviewPeaks);

    const initialLoop: LoopRange = {
      startSec: 0,
      endSec: result.audio.durationSec,
      enabled: false,
    };
    audioClock.applyStatus({
      state: 'paused',
      positionSec: 0,
      durationSec: result.audio.durationSec,
      loop: initialLoop,
    });

    useAudioStore.setState({
      importStatus: 'idle',
      importFileName: null,
      importProgress: null,
      importError: null,
      liveAnnouncement: translate('import.completedLive', { file: fileName }),
      peaksInfo: result.peaks,
      overviewPeaks,
      playbackState: 'paused',
      durationSec: result.audio.durationSec,
      loop: initialLoop,
      followPausedByScroll: false,
      analysisStatus: 'idle',
      analysisProgress: null,
      analysis: null,
      structureStatus: 'idle',
      structureProgress: null,
      structureResult: null,
    });

    useProjectStore.getState().open(project);
    // No grid for the new file yet: clear any previous project's engine grid,
    // then detect tempo/meter in the background (progress in the toolbar).
    syncGridToEngine(backend, null);
    void analyzeBeat(backend);

    if (result.longAudioWarning) {
      toast.warning(translate('import.longAudioWarning'));
    }
    return true;
  } catch (error) {
    if (importId !== activeImportId) return false;

    if (isCommandError(error) && error.code === 'cancelled') {
      useAudioStore.setState({
        importStatus: 'idle',
        importFileName: null,
        importProgress: null,
        importError: null,
        liveAnnouncement: translate('import.cancelledLive'),
      });
      return false;
    }

    backend.log('error', `audio import failed (${fileName}): ${errorForLog(error)}`);
    const message = describeError(error, fileName);
    const code = isCommandError(error) ? error.code : 'unknown';

    if (useProjectStore.getState().project) {
      useAudioStore.setState({
        importStatus: 'idle',
        importFileName: null,
        importProgress: null,
        importError: null,
        liveAnnouncement: message,
      });
      toast.error(message);
    } else {
      useAudioStore.setState({
        importStatus: 'error',
        importFileName: fileName,
        importProgress: null,
        importError: { code, message, fileName },
        liveAnnouncement: message,
      });
    }
    return false;
  }
}

/** Opens the filtered audio file dialog and imports the chosen file if not cancelled. */
export async function pickAndImportBeat(backend: Backend): Promise<boolean> {
  try {
    const picked = await backend.pickAudioFile(translate('import.dialogFilterName'));
    if (!picked) return false;
    return await importBeatFromPath(backend, picked);
  } catch (error) {
    backend.log('error', `audio picker failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
    return false;
  }
}

/** Cancels the currently running beat import cleanly. */
export function cancelBeatImport(backend: Backend): void {
  activeImportId++;
  useAudioStore.setState({
    importStatus: 'idle',
    importFileName: null,
    importProgress: null,
    importError: null,
    liveAnnouncement: translate('import.cancelledLive'),
  });
  void backend.cancelAudioImport().catch((error: unknown) => {
    backend.log('warn', `cancel import ignored error: ${errorForLog(error)}`);
  });
}

/** Structural view of the mock-only demo seeding helper (plan S14b/B18). */
interface DemoSeedableBackend {
  seedLoadedAudio(durationSec: number): PeakLevelInfo[];
}

function demoSeedableBackend(backend: Backend): DemoSeedableBackend | null {
  if (backend.kind !== 'mock') return null;
  const candidate = backend as Backend & Partial<DemoSeedableBackend>;
  return typeof candidate.seedLoadedAudio === 'function'
    ? (candidate as DemoSeedableBackend)
    : null;
}

/**
 * Opens the built-in demo project and seeds mock playback audio when running
 * under `MockBackend`. The demo data and mock backend are imported
 * dynamically (plan S14b, B18) so they stay out of the production bundle
 * that Tauri ships; they load only when a demo actually opens.
 */
export async function openDemoProject(
  backend: Backend,
  options: { tempoMap?: boolean; worstCase?: boolean } = {},
): Promise<void> {
  const [{ createDemoProject }, mock, worst] = await Promise.all([
    import('@/lib/demo/demo-project'),
    backend.kind === 'mock' || options.tempoMap
      ? import('@/lib/backend/mock-backend')
      : Promise.resolve(null),
    // Worst-case data for text-fit checks (S14e): browser demo only.
    options.worstCase ? import('@/lib/demo/worst-case') : Promise.resolve(null),
  ]);
  const demo = worst ? worst.createWorstCaseProject() : createDemoProject(options);
  const seedable = demoSeedableBackend(backend);
  invalidateRunningAnalyses(backend);
  clearPeakCache();
  if (seedable) {
    const levels = seedable.seedLoadedAudio(demo.audio.durationSec);
    const coarsest = levels.length - 1;
    const overviewPeaks = coarsest >= 0 ? await backend.getAudioPeaks(coarsest) : null;
    seedPeakCache(coarsest, overviewPeaks);
    const initialLoop: LoopRange = { startSec: 0, endSec: demo.audio.durationSec, enabled: false };
    audioClock.applyStatus({
      state: 'paused',
      positionSec: 0,
      durationSec: demo.audio.durationSec,
      loop: initialLoop,
    });
    useAudioStore.setState({
      importStatus: 'idle',
      importError: null,
      peaksInfo: {
        sampleRate: demo.audio.sampleRate,
        totalFrames: Math.round(demo.audio.durationSec * demo.audio.sampleRate),
        levels,
      },
      overviewPeaks,
      playbackState: 'paused',
      durationSec: demo.audio.durationSec,
      loop: initialLoop,
      followPausedByScroll: false,
    });
  } else {
    audioClock.reset();
  }
  useProjectStore.getState().open(demo);
  useAudioStore.setState({
    analysisStatus: 'idle',
    analysisProgress: null,
    analysis:
      options.tempoMap && demo.grid && mock
        ? {
            ...mock.MOCK_GRID_ANALYSIS,
            bpm: demo.grid.bpm,
            firstDownbeatSec: demo.grid.firstDownbeatSec,
            tempoSegments: demo.grid.tempoSegments.map((s) => ({ ...s })),
          }
        : null,
    structureStatus: 'idle',
    structureProgress: null,
  });
  syncGridToEngine(backend, demo.grid);
  if (seedable && demo.grid) {
    // Demo sections already exist; only the transient vocal-space/key data
    // is fetched so the strip and key chip show in the browser demo (S06).
    try {
      const structure = await backend.analyzeStructure(demo.grid);
      useAudioStore.setState({ structureResult: structure });
    } catch (error) {
      backend.log('warn', `demo structure analysis failed: ${errorForLog(error)}`);
    }
  }
}

/** Resets audio state (used when closing a project or between tests). */
export function resetAudioState(): void {
  activeImportId++;
  activeAnalysisId++;
  activeStructureId++;
  clearPeakCache();
  audioClock.reset();
  useAudioStore.setState({
    importStatus: 'idle',
    importFileName: null,
    importProgress: null,
    importError: null,
    liveAnnouncement: '',
    draggingFiles: false,
    peaksInfo: null,
    overviewPeaks: null,
    playbackState: 'stopped',
    durationSec: 0,
    loop: DEFAULT_LOOP,
    followPlayhead: true,
    followPausedByScroll: false,
    analysisStatus: 'idle',
    analysisProgress: null,
    analysis: null,
    structureStatus: 'idle',
    structureProgress: null,
    structureResult: null,
    showVocalSpace: true,
    metronomeEnabled: false,
    metronomeVolume: 0.7,
  });
}

/** Closes the open project, stops playback and returns to the welcome screen (S09). */
export async function closeCurrentProject(backend: Backend): Promise<void> {
  invalidateRunningAnalyses(backend);
  if (useAudioStore.getState().playbackState === 'playing') {
    await backend.playbackPause().catch(() => undefined);
  }
  syncGridToEngine(backend, null);
  resetAudioState();
  useProjectStore.getState().close();
}

/**
 * Loads the backing audio for an opened/recovered `.lwh` project without
 * discarding its saved grid, sections, lyrics or timing overrides (S09).
 */
export async function loadAudioForSavedProject(
  backend: Backend,
  project: Project,
  audioPath: string,
  options: { filePath?: string | null; dirty?: boolean; reanalyze?: boolean } = {},
): Promise<boolean> {
  const importId = ++activeImportId;
  const fileName = fileNameFromPath(audioPath);

  useAudioStore.setState({
    importStatus: 'loading',
    importFileName: fileName,
    importProgress: { stage: 'hashing', percent: 0 },
    importError: null,
    liveAnnouncement: translate('import.startedLive', { file: fileName }),
  });

  try {
    const result = await backend.importAudio(audioPath, (progress) => {
      if (importId === activeImportId) {
        useAudioStore.setState({ importProgress: progress });
      }
    });
    if (importId !== activeImportId) return false;

    const coarsestLevel = result.peaks.levels.length - 1;
    const overviewPeaks = coarsestLevel >= 0 ? await backend.getAudioPeaks(coarsestLevel) : null;
    if (importId !== activeImportId) return false;

    invalidateRunningAnalyses(backend);
    clearPeakCache();
    seedPeakCache(coarsestLevel, overviewPeaks);

    const savedLoop = project.ui?.loopRange;
    const initialLoop: LoopRange =
      savedLoop && savedLoop.endSec > savedLoop.startSec
        ? {
            startSec: Math.max(0, Math.min(savedLoop.startSec, result.audio.durationSec)),
            endSec: Math.max(0, Math.min(savedLoop.endSec, result.audio.durationSec)),
            enabled: savedLoop.enabled,
          }
        : { startSec: 0, endSec: result.audio.durationSec, enabled: false };

    audioClock.applyStatus({
      state: 'paused',
      positionSec: 0,
      durationSec: result.audio.durationSec,
      loop: initialLoop,
    });

    const nextProject: Project = {
      ...project,
      audio: {
        ...result.audio,
        ...(project.audio.relativePath ? { relativePath: project.audio.relativePath } : {}),
      },
      ...(options.reanalyze ? { grid: null } : {}),
    };

    useAudioStore.setState({
      importStatus: 'idle',
      importFileName: null,
      importProgress: null,
      importError: null,
      liveAnnouncement: translate('import.completedLive', { file: fileName }),
      peaksInfo: result.peaks,
      overviewPeaks,
      playbackState: 'paused',
      durationSec: result.audio.durationSec,
      loop: initialLoop,
      followPausedByScroll: false,
      showVocalSpace: nextProject.ui?.showVocalSpace ?? true,
      analysisStatus: 'idle',
      analysisProgress: null,
      analysis: null,
      structureStatus: 'idle',
      structureProgress: null,
      structureResult: nextProject.ui?.key
        ? { sections: [], vocalSpace: [], totalBars: 0, key: nextProject.ui.key }
        : null,
    });

    const editorUi = useEditorUiStore.getState();
    editorUi.setFollowLyrics(nextProject.ui?.followLyrics ?? true);
    editorUi.setFindOptions({
      caseSensitive: nextProject.ui?.findCaseSensitive ?? false,
      wholeWord: nextProject.ui?.findWholeWord ?? false,
    });
    editorUi.setFlowTarget(nextProject.ui?.flowTarget ?? 'normal');

    useProjectStore.getState().open(nextProject, {
      filePath: options.filePath ?? null,
      dirty: options.dirty ?? false,
    });

    if (
      initialLoop.enabled ||
      initialLoop.startSec > 0 ||
      initialLoop.endSec < result.audio.durationSec
    ) {
      void backend.playbackSetLoop(initialLoop).catch((error: unknown) => {
        backend.log('warn', `restore loop failed: ${errorForLog(error)}`);
      });
    }

    if (options.reanalyze || nextProject.grid === null) {
      syncGridToEngine(backend, null);
      void analyzeBeat(backend, { force: Boolean(options.reanalyze) });
    } else {
      syncGridToEngine(backend, nextProject.grid);
      const openedId = nextProject.id;
      const grid = nextProject.grid;
      // Hydrate vocal-space strip & key from cache without altering saved sections.
      void backend
        .analyzeStructure(grid)
        .then((structure) => {
          if (useProjectStore.getState().project?.id === openedId) {
            useAudioStore.setState({ structureResult: structure });
          }
        })
        .catch(() => undefined);
    }

    if (result.longAudioWarning) {
      toast.warning(translate('import.longAudioWarning'));
    }
    return true;
  } catch (error) {
    if (importId !== activeImportId) return false;
    useAudioStore.setState({
      importStatus: 'idle',
      importFileName: null,
      importProgress: null,
      importError: null,
    });
    if (isCommandError(error) && error.code === 'cancelled') {
      return false;
    }
    backend.log('error', `load project audio failed (${fileName}): ${errorForLog(error)}`);
    toast.error(describeError(error, fileName));
    return false;
  }
}
