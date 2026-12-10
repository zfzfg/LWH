import { create } from 'zustand';
import type { RecordingMode, RecordingState } from '@/lib/backend';

interface TakesState {
  /** Recording start mode picked in the takes tab (S13). */
  mode: RecordingMode;
  /** Live recorder state from the ~10 Hz status poll. */
  recordingState: RecordingState;
  /** Smoothed peak level (`0..=1`) for the meter. */
  levelPeak: number;
  /** RMS level (`0..=1`) for the meter. */
  levelRms: number;
  /** Seconds since the music started for the current take. */
  elapsedSec: number;
  /** Take ids whose WAV files the mixer could not load (missing files). */
  unavailableIds: string[];
  /** Lane peak envelopes by absolute WAV path (`0..=1`, 256 buckets). */
  peaksByPath: Record<string, number[]>;
  /** Resolved takes folder of the current project (`null` until known). */
  takesDir: string | null;
  /** Project id `takesDir` was resolved for (cache invalidation). */
  takesDirProjectId: string | null;
  /** Why the input meter could not open (shown inline in the tab, S13b). */
  monitorError: unknown;
  setMode: (mode: RecordingMode) => void;
  setRecordingSnapshot: (snapshot: {
    state: RecordingState;
    levelPeak: number;
    levelRms: number;
    elapsedSec: number;
  }) => void;
  setUnavailableIds: (ids: string[]) => void;
  setPeaks: (path: string, peaks: number[]) => void;
  clearPeaks: () => void;
  setTakesDir: (dir: string | null) => void;
  resetForProject: () => void;
}

/** Transient recording UI state (plan S13); take metadata lives in the project. */
export const useTakesStore = create<TakesState>((set) => ({
  mode: 'playhead',
  recordingState: 'idle',
  levelPeak: 0,
  levelRms: 0,
  elapsedSec: 0,
  unavailableIds: [],
  peaksByPath: {},
  takesDir: null,
  takesDirProjectId: null,
  monitorError: null,
  setMode: (mode) => {
    set({ mode });
  },
  setRecordingSnapshot: (snapshot) => {
    set({
      recordingState: snapshot.state,
      levelPeak: snapshot.levelPeak,
      levelRms: snapshot.levelRms,
      elapsedSec: snapshot.elapsedSec,
    });
  },
  setUnavailableIds: (ids) => {
    set({ unavailableIds: ids });
  },
  setPeaks: (path, peaks) => {
    set((s) => (s.peaksByPath[path] ? s : { peaksByPath: { ...s.peaksByPath, [path]: peaks } }));
  },
  clearPeaks: () => {
    set({ peaksByPath: {} });
  },
  setTakesDir: (dir) => {
    set({ takesDir: dir });
  },
  resetForProject: () => {
    set({
      recordingState: 'idle',
      levelPeak: 0,
      levelRms: 0,
      elapsedSec: 0,
      unavailableIds: [],
      peaksByPath: {},
      takesDir: null,
      takesDirProjectId: null,
      monitorError: null,
    });
  },
}));
