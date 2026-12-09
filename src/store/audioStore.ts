import { create } from 'zustand';
import { toast } from '@/components/ui/Toaster';
import { i18n, translate } from '@/i18n';
import { AudioClock, type FrameAnimator, type PositionListener } from '@/lib/audio/audio-clock';
import { fileNameFromPath } from '@/lib/audio/formats';
import {
  MockBackend,
  type Backend,
  type ImportProgress,
  type LoopRange,
  type PeakPyramidInfo,
  type PlaybackState,
  type PlaybackStatus,
} from '@/lib/backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { describeError, errorForLog, isCommandError } from '@/lib/errors';
import { createProjectFromAudioImport, type SongLanguage } from '@/lib/project/types';
import { useProjectStore } from './projectStore';

export type ImportPhase = 'idle' | 'loading' | 'error';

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
    });

    useProjectStore.getState().open(project);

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

/** Opens the built-in demo project and seeds mock playback audio when running under `MockBackend`. */
export async function openDemoProject(backend: Backend): Promise<void> {
  const demo = createDemoProject();
  clearPeakCache();
  if (backend instanceof MockBackend) {
    const levels = backend.seedLoadedAudio(demo.audio.durationSec);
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
}

/** Resets audio state (used when closing a project or between tests). */
export function resetAudioState(): void {
  activeImportId++;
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
  });
}
