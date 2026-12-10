import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, MockBackend, mockTakesDir } from '@/lib/backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTakesStore } from '@/store/takesStore';
import {
  deleteTake,
  nudgeTake,
  refreshTakesMix,
  setMonitoring,
  setRecordingMode,
  shutdownTakes,
  startRecording,
  stopAndSaveRecording,
  updateTake,
} from './takes-actions';

function setup(backend = new MockBackend()) {
  const project = createDemoProject();
  project.takes = [];
  useProjectStore.getState().open(project, { filePath: '/demo/Demo.lwh' });
  backend.seedLoadedAudio(120);
  return backend;
}

beforeEach(() => {
  useHistoryStore.getState().clear();
  useTakesStore.getState().resetForProject();
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('takes actions with MockBackend (S13)', () => {
  it('records a playhead take, saves it and pushes it to the mixer', async () => {
    const backend = setup();
    await setMonitoring(backend, true);
    expect(useTakesStore.getState().recordingState).toBe('monitoring');

    expect(await startRecording(backend)).toBe(true);
    expect(useTakesStore.getState().recordingState).toBe('recording');

    await new Promise((resolve) => setTimeout(resolve, 60));
    const take = await stopAndSaveRecording(backend);
    expect(take).not.toBeNull();
    const takes = useProjectStore.getState().project?.takes ?? [];
    expect(takes).toHaveLength(1);
    expect(takes[0]?.name).toBe('Take 1');
    expect(takes[0]?.durationSec).toBeGreaterThan(0);
    expect(takes[0]?.fileName).toMatch(/^take-.*\.wav$/);
    // Mixer received the new take with its beside-project path.
    expect(backend.lastTakeMix.some((input) => input.path.endsWith(takes[0]?.fileName ?? ''))).toBe(
      true,
    );
    await shutdownTakes(backend);
  });

  it('undo removes a recorded take, redo restores it', async () => {
    const backend = setup();
    await setMonitoring(backend, true);
    await startRecording(backend);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await stopAndSaveRecording(backend);
    expect(useProjectStore.getState().project?.takes).toHaveLength(1);

    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.takes).toHaveLength(0);
    useHistoryStore.getState().redo();
    expect(useProjectStore.getState().project?.takes).toHaveLength(1);
    await shutdownTakes(backend);
  });

  it('rejects loop recording without an active loop', async () => {
    const backend = setup();
    setRecordingMode('loop');
    await setMonitoring(backend, true);
    expect(await startRecording(backend)).toBe(false);
    expect(backend.calls.some((c) => c.startsWith('recordingStart'))).toBe(false);
    await shutdownTakes(backend);
  });

  it('surfaces a blocked microphone as an error and stays idle', async () => {
    const backend = setup(new MockBackend({ failRecording: true }));
    await setMonitoring(backend, true);
    expect(await startRecording(backend)).toBe(false);
    expect(useTakesStore.getState().recordingState).not.toBe('recording');
  });

  it('mute, volume and nudge edits are undoable and refresh the mix', async () => {
    const backend = setup();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { filePath: '/demo/Demo.lwh' });
    const demoTake = project.takes[0];
    expect(demoTake).toBeDefined();
    if (!demoTake) return;
    await refreshTakesMix(backend);
    expect(backend.lastTakeMix.map((i) => i.take.id)).toEqual(['demo-take-1']);

    updateTake(backend, demoTake.id, { muted: true, volume: 0.5 });
    expect(useProjectStore.getState().project?.takes[0]?.muted).toBe(true);
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.takes[0]?.muted).toBe(false);

    const beforeSec = demoTake.startSec;
    nudgeTake(backend, demoTake.id, 10);
    const nudged = useProjectStore.getState().project?.takes[0];
    expect(nudged?.startSec).toBeCloseTo(beforeSec + 0.01, 9);
    expect(nudged?.offsetMs).toBe(demoTake.offsetMs + 10);
  });

  it('delete + undo restores the take metadata', async () => {
    const backend = setup();
    useProjectStore.getState().open(createDemoProject());
    await refreshTakesMix(backend);
    deleteTake(backend, 'demo-take-1');
    expect(useProjectStore.getState().project?.takes).toHaveLength(0);
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.takes).toHaveLength(1);
  });

  it('mock takes dir mirrors beside-project and app-data resolution', () => {
    expect(mockTakesDir('p1', '/music/night.lwh')).toBe('/music/night.takes');
    expect(mockTakesDir('p1', null)).toBe('(demo)/user/takes/p1');
    expect(mockTakesDir('a/b:c', null)).toBe('(demo)/user/takes/a-b-c');
  });
});
