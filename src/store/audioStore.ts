import { create } from 'zustand';
import { toast } from '@/components/ui/Toaster';
import { i18n, translate } from '@/i18n';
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

  applyPlaybackStatus: (status: PlaybackStatus) => void;
  setDraggingFiles: (dragging: boolean) => void;
  clearImportError: () => void;
}

const DEFAULT_LOOP: LoopRange = { startSec: 0, endSec: 0, enabled: false };

let latestPositionSec = 0;
const positionListeners = new Set<(positionSec: number) => void>();
let activeImportId = 0;

/** Latest playback position in seconds without subscribing a component to re-renders. */
export function getPlaybackPosition(): number {
  return latestPositionSec;
}

/** Subscribes to ~30 Hz playback position updates for DOM-ref time/playhead elements. */
export function subscribePlaybackPosition(listener: (positionSec: number) => void): () => void {
  positionListeners.add(listener);
  return () => {
    positionListeners.delete(listener);
  };
}

function setPlaybackPosition(positionSec: number): void {
  latestPositionSec = positionSec;
  for (const listener of positionListeners) {
    listener(positionSec);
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

  applyPlaybackStatus: (status) => {
    setPlaybackPosition(status.positionSec);
    const prev = get();
    if (
      status.state !== prev.playbackState ||
      status.durationSec !== prev.durationSec ||
      status.loop.enabled !== prev.loop.enabled ||
      status.loop.startSec !== prev.loop.startSec ||
      status.loop.endSec !== prev.loop.endSec
    ) {
      set({
        playbackState: status.state,
        durationSec: status.durationSec,
        loop: status.loop,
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
}));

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
    setPlaybackPosition(0);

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
      loop: { startSec: 0, endSec: result.audio.durationSec, enabled: false },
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
  setPlaybackPosition(0);
  if (backend instanceof MockBackend) {
    const levels = backend.seedLoadedAudio(demo.audio.durationSec);
    const coarsest = levels.length - 1;
    const overviewPeaks = coarsest >= 0 ? await backend.getAudioPeaks(coarsest) : null;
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
      loop: { startSec: 0, endSec: demo.audio.durationSec, enabled: false },
    });
  }
  useProjectStore.getState().open(demo);
}

/** Resets audio state (used when closing a project or between tests). */
export function resetAudioState(): void {
  activeImportId++;
  setPlaybackPosition(0);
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
  });
}
