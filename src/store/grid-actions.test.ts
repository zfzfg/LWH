import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockBackend } from '@/lib/backend';
import { MOCK_GRID_ANALYSIS } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Grid } from '@/lib/project/types';
import {
  analyzeBeat,
  cancelBeatAnalysis,
  resetAudioState,
  useAudioStore,
} from '@/store/audioStore';
import { applyGrid, applyGridLive, commitLiveGridEdit, registerTap } from '@/store/grid-actions';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';

function openDemo(backend: MockBackend): Grid {
  const project = createDemoProject();
  useProjectStore.getState().open(project);
  backend.seedLoadedAudio(project.audio.durationSec);
  const grid = project.grid;
  if (!grid) throw new Error('demo project must have a grid');
  return grid;
}

beforeEach(() => {
  useProjectStore.getState().close();
  resetAudioState();
});

afterEach(() => {
  vi.restoreAllMocks();
  useProjectStore.getState().close();
  resetAudioState();
});

describe('grid actions + global history', () => {
  it('applies edits undoably and syncs the engine grid', () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);

    expect(applyGrid(backend, { ...grid, bpm: 100 }, 'bpm')).toBe(true);
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(100);
    expect(backend.getMockEngineGrid()?.bpm).toBe(100);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    expect(useHistoryStore.getState().undoStack[0]?.undoLabelKey).toBe('history.undoBpm');

    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(92);
    expect(backend.getMockEngineGrid()?.bpm).toBe(92);

    useHistoryStore.getState().redo();
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(100);
  });

  it('refuses edits on a locked grid unless forced (lock toggle)', () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);
    const locked = { ...grid, locked: true };
    useProjectStore.getState().setGrid(locked);

    expect(applyGrid(backend, { ...locked, bpm: 80 }, 'bpm')).toBe(false);
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(92);

    // Unlocking is allowed (force) and itself undoable.
    expect(applyGrid(backend, { ...locked, locked: false }, 'lock', { force: true })).toBe(true);
    expect(useProjectStore.getState().project?.grid?.locked).toBe(false);
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid?.locked).toBe(true);
  });

  it('coalesces live edits into one history entry', () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);

    applyGridLive(backend, { ...grid, firstDownbeatSec: 0.6 });
    applyGridLive(backend, { ...grid, firstDownbeatSec: 0.7 });
    commitLiveGridEdit(backend, grid, 'shift', { ...grid, firstDownbeatSec: 0.7 });

    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid?.firstDownbeatSec).toBeCloseTo(0.52, 6);
    useHistoryStore.getState().redo();
    expect(useProjectStore.getState().project?.grid?.firstDownbeatSec).toBeCloseTo(0.7, 6);
  });

  it('applies tap tempo as one undoable edit after a pause', async () => {
    const backend = new MockBackend();
    openDemo(backend);
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    registerTap(backend);
    now += 500;
    registerTap(backend);
    now += 500;
    registerTap(backend);
    now += 500;
    const estimate = registerTap(backend);
    expect(estimate.bpm).toBeCloseTo(120, 0);

    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(useProjectStore.getState().project?.grid?.bpm).toBeCloseTo(120, 0);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    expect(useHistoryStore.getState().undoStack[0]?.undoLabelKey).toBe('history.undoTapTempo');

    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(92);
  });
});

describe('analyzeBeat', () => {
  it('requires confirmation over a manual grid, then applies undoably', async () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);
    useProjectStore.getState().setGrid({ ...grid, source: 'manual', bpm: 88 });

    expect(await analyzeBeat(backend)).toBe('needsConfirmation');
    expect(useAudioStore.getState().analysisStatus).toBe('idle');
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(88);

    expect(await analyzeBeat(backend, { force: true })).toBe('done');
    const applied = useProjectStore.getState().project?.grid;
    expect(applied?.bpm).toBe(MOCK_GRID_ANALYSIS.bpm);
    expect(applied?.source).toBe('analysis');
    expect(useAudioStore.getState().analysis?.bpm).toBe(92);
    expect(backend.getMockEngineGrid()?.bpm).toBe(92);

    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(88);
  });

  it('reports progress stages and cancellation', async () => {
    const backend = new MockBackend({
      onAnalyzeGrid: async (onProgress, signal) => {
        onProgress?.({ stage: 'computingFeatures', percent: 10 });
        await new Promise((resolve) => setTimeout(resolve, 30));
        if (signal?.cancelled) {
          throw Object.assign(new Error('cancelled'), { code: 'cancelled', message: 'cancelled' });
        }
        return MOCK_GRID_ANALYSIS;
      },
    });
    openDemo(backend);

    const pending = analyzeBeat(backend);
    await vi.waitFor(() => {
      expect(useAudioStore.getState().analysisStatus).toBe('running');
      expect(useAudioStore.getState().analysisProgress?.percent).toBe(10);
    });
    cancelBeatAnalysis(backend);
    expect(await pending).toBe('cancelled');
    expect(useAudioStore.getState().analysisStatus).toBe('idle');
    // Grid untouched by the cancelled run.
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(92);
  });
});
