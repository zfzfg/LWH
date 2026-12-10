import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend, mockTakesDir } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTakesStore } from '@/store/takesStore';
import {
  beginTakesSession,
  deleteTake,
  endTakesSession,
  noteTakesSaved,
  relocateTakesAfterSave,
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

beforeEach(async () => {
  // Stop a poll timer a previous test may have left bound to its backend.
  await shutdownTakes(new MockBackend());
  useHistoryStore.getState().clear();
  useTakesStore.getState().resetForProject();
  setRecordingMode('playhead');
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

  it('keeps a deleted take file the saved project still references (S13b)', async () => {
    // Regression: the WAV of a deleted take used to vanish after 8 s even
    // when the project was then closed with "Don't save" – the saved `.lwh`
    // pointed at a missing file.
    const backend = setup();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { filePath: '/demo/Demo.lwh' });
    beginTakesSession(project.id, project.takes);
    await refreshTakesMix(backend);
    // Seed the WAV of the demo take beside the project.
    await backend.moveTakeFiles(
      '(demo)/user/takes/demo-project',
      '/demo/Demo.takes',
      ['demo-take-01.wav'],
      false,
    );
    const path = '/demo/Demo.takes/demo-take-01.wav';
    expect(backend.hasTakeFile(path)).toBe(true);
    vi.useFakeTimers();
    try {
      deleteTake(backend, 'demo-take-1');
      vi.advanceTimersByTime(60_000);
    } finally {
      vi.useRealTimers();
    }
    expect(backend.hasTakeFile(path)).toBe(true);
    // Close without saving: the saved version still needs the file.
    await endTakesSession(backend);
    expect(backend.hasTakeFile(path)).toBe(true);
  });

  it('removes unsaved takes on close and deleted ones after a save (S13b)', async () => {
    const backend = setup();
    const project = useProjectStore.getState().project;
    if (!project) throw new Error('no project');
    beginTakesSession(project.id, project.takes);
    await setMonitoring(backend, true);
    await startRecording(backend);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const first = await stopAndSaveRecording(backend);
    await startRecording(backend);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await stopAndSaveRecording(backend);
    if (!first || !second) throw new Error('no takes');
    const dir = useTakesStore.getState().takesDir ?? '';
    // Save with both takes, then delete the first one and save again.
    noteTakesSaved();
    deleteTake(backend, first.id);
    noteTakesSaved();
    // Record a third take that is never saved.
    await startRecording(backend);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const third = await stopAndSaveRecording(backend);
    if (!third) throw new Error('no take');
    await shutdownTakes(backend);
    await endTakesSession(backend);
    expect(backend.hasTakeFile(`${dir}/${first.fileName}`)).toBe(false);
    expect(backend.hasTakeFile(`${dir}/${second.fileName}`)).toBe(true);
    expect(backend.hasTakeFile(`${dir}/${third.fileName}`)).toBe(false);
  });

  it('Save As copies takes so the original project keeps them (S13b)', async () => {
    const backend = setup();
    await setMonitoring(backend, true);
    await startRecording(backend);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const take = await stopAndSaveRecording(backend);
    if (!take) throw new Error('no take');
    await shutdownTakes(backend);
    useProjectStore.setState({ filePath: '/other/Copy.lwh' });
    await relocateTakesAfterSave(backend, '/demo/Demo.lwh');
    expect(backend.calls).toContain('copyTakeFiles:/demo/Demo.takes->/other/Copy.takes');
    expect(backend.hasTakeFile(`/demo/Demo.takes/${take.fileName}`)).toBe(true);
    expect(backend.hasTakeFile(`/other/Copy.takes/${take.fileName}`)).toBe(true);
  });

  it('closing the takes tab keeps a running take and closes the mic afterwards (S13b)', async () => {
    // The microphone opens only for the tab (no OS mic indicator or macOS
    // prompt just for opening a project); hiding the tab mid-take must not
    // cancel it.
    const backend = setup();
    await setMonitoring(backend, true);
    await startRecording(backend);
    await setMonitoring(backend, false);
    expect(backend.calls).not.toContain('recordingCancel');
    expect(useTakesStore.getState().recordingState).toBe('recording');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(await stopAndSaveRecording(backend)).not.toBeNull();
    expect(backend.calls).toContain('recordingMonitorStop');
    expect(useTakesStore.getState().recordingState).toBe('idle');
  });

  it('shows a blocked microphone inline instead of a toast per tab visit (S13b)', async () => {
    const backend = setup(new MockBackend({ failRecording: true }));
    await setMonitoring(backend, true);
    expect(useTakesStore.getState().monitorError).not.toBeNull();
  });

  it('mock takes dir mirrors beside-project and app-data resolution', () => {
    expect(mockTakesDir('p1', '/music/night.lwh')).toBe('/music/night.takes');
    expect(mockTakesDir('p1', null)).toBe('(demo)/user/takes/p1');
    expect(mockTakesDir('a/b:c', null)).toBe('(demo)/user/takes/a-b-c');
  });
});
