import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockBackend } from '@/lib/backend/mock-backend';
import { MOCK_GRID_ANALYSIS } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { totalBarsFor, withBpm, withSegmentBpm } from '@/lib/grid/grid-math';
import { barStartSec, type Grid } from '@/lib/project/types';
import { isValidPartition } from '@/lib/structure/section-ops';
import { timingMapFor } from '@/lib/timing/timing-engine';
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

describe('sections follow the music on grid edits (S06c)', () => {
  const startTimes = (grid: Grid) =>
    (useProjectStore.getState().project?.sections ?? []).map((s) => barStartSec(grid, s.startBar));

  it('doubling the tempo keeps every section at its place in the audio', () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);
    const before = useProjectStore.getState().project?.sections ?? [];
    const timesBefore = startTimes(grid);
    const doubled = withBpm(grid, grid.bpm * 2);
    expect(applyGrid(backend, doubled, 'tempoFactor')).toBe(true);

    const project = useProjectStore.getState().project;
    const total = totalBarsFor(doubled, project?.audio.durationSec ?? 0);
    expect(isValidPartition(project?.sections ?? [], total)).toBe(true);
    startTimes(doubled).forEach((t, i) => {
      expect(t).toBeCloseTo(timesBefore[i] ?? -1, 6);
    });
    expect(project?.sections[1]?.barCount).toBe((before[1]?.barCount ?? 0) * 2);

    // One undo restores grid and sections together.
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid).toBe(grid);
    expect(JSON.stringify(useProjectStore.getState().project?.sections)).toBe(
      JSON.stringify(before),
    );
    useHistoryStore.getState().redo();
    expect(useProjectStore.getState().project?.sections[1]?.barCount).toBe(
      (before[1]?.barCount ?? 0) * 2,
    );
  });

  it('a live run re-anchors the original sections and commits one entry', () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);
    const before = useProjectStore.getState().project?.sections ?? [];
    for (const bpm of [100, 130, 184]) applyGridLive(backend, withBpm(grid, bpm));
    commitLiveGridEdit(backend, grid, 'bpm');
    // 184 = 2 × 92: exactly the doubled partition, no accumulated rounding.
    expect(useProjectStore.getState().project?.sections[1]?.barCount).toBe(
      (before[1]?.barCount ?? 0) * 2,
    );
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    useHistoryStore.getState().undo();
    expect(JSON.stringify(useProjectStore.getState().project?.sections)).toBe(
      JSON.stringify(before),
    );
  });

  it('pure lock toggles leave the sections untouched', () => {
    const backend = new MockBackend();
    const grid = openDemo(backend);
    const before = useProjectStore.getState().project?.sections;
    applyGrid(backend, { ...grid, locked: true }, 'lock', { force: true });
    expect(useProjectStore.getState().project?.sections).toBe(before);
  });
});

describe('per-segment tempo editing (S08c)', () => {
  function openSegmentedDemo(backend: MockBackend): Grid {
    const project = createDemoProject({ tempoMap: true });
    useProjectStore.getState().open(project);
    backend.seedLoadedAudio(project.audio.durationSec);
    if (!project.grid) throw new Error('tempoMap demo must have a grid');
    return project.grid;
  }

  it('edits one segment BPM live, keeps sections & timing consistent, syncs engine and undoes', () => {
    const backend = new MockBackend();
    const grid = openSegmentedDemo(backend);
    const beforeSections = useProjectStore.getState().project?.sections ?? [];
    const verseStartSecBefore = barStartSec(grid, beforeSections[1]?.startBar ?? 4);

    // Live edit on segment 0 (doubling 104 -> 208 BPM): segment 1 stays 92 BPM and
    // sections re-anchor in time (Intro becomes 8 bars, Verse still starts at ~9.75 s).
    applyGridLive(backend, withSegmentBpm(grid, 0, 150));
    applyGridLive(backend, withSegmentBpm(grid, 0, 208));
    commitLiveGridEdit(backend, grid, 'bpm');

    const after = useProjectStore.getState().project;
    expect(after?.grid?.tempoSegments).toHaveLength(2);
    expect(after?.grid?.tempoSegments[0]?.bpm).toBe(208);
    expect(after?.grid?.tempoSegments[1]?.bpm).toBe(92);
    expect(after?.sections[0]?.barCount).toBe(8);
    expect(after?.sections[1]?.startBar).toBe(8);
    if (!after?.grid) throw new Error('grid missing');
    expect(barStartSec(after.grid, after.sections[1]?.startBar ?? 0)).toBeCloseTo(
      verseStartSecBefore,
      4,
    );

    // Audio engine & karaoke timing map see the updated segment grid.
    expect(backend.getMockEngineGrid()?.tempoSegments[0]?.bpm).toBe(208);
    expect(backend.getMockEngineGrid()?.tempoSegments[1]?.bpm).toBe(92);
    const map = timingMapFor(after);
    const firstVerseLine = map.lines.find((l) => l.sectionId === after.sections[1]?.id);
    expect(firstVerseLine?.startSec).toBeCloseTo(verseStartSecBefore, 3);

    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid).toEqual(grid);
    expect(useProjectStore.getState().project?.sections[1]?.startBar).toBe(4);
    expect(backend.getMockEngineGrid()?.tempoSegments[0]?.bpm).toBe(104);
  });

  it('tapping tempo for a specific segment updates only that segment undoably', async () => {
    const backend = new MockBackend();
    const grid = openSegmentedDemo(backend);
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    registerTap(backend, 1);
    now += 500;
    registerTap(backend, 1);
    now += 500;
    registerTap(backend, 1);
    now += 500;
    const estimate = registerTap(backend, 1);
    expect(estimate.bpm).toBeCloseTo(120, 0);

    await new Promise((resolve) => setTimeout(resolve, 800));
    const edited = useProjectStore.getState().project?.grid;
    expect(edited?.tempoSegments).toHaveLength(2);
    expect(edited?.tempoSegments[0]?.bpm).toBe(104);
    expect(edited?.tempoSegments[1]?.bpm).toBeCloseTo(120, 0);
    expect(backend.getMockEngineGrid()?.tempoSegments[1]?.bpm).toBeCloseTo(120, 0);

    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.grid).toEqual(grid);
  });
});
