import { toast } from '@/components/ui/Toaster';
import { translate } from '@/i18n';
import type { Backend, RecordingMode, RecordingResult, TakeMixInput } from '@/lib/backend';
import { describeError, errorForLog } from '@/lib/errors';
import type { Take } from '@/lib/project/types';
import { useAudioStore } from '@/store/audioStore';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTakesStore } from '@/store/takesStore';
import { takeMixInputs, takePathInDir } from './take-paths';

export { takeMixInputs, takePathInDir };

/** Milliseconds a deleted take's WAV survives so Undo can restore it (S13). */
const DELETE_GRACE_MS = 8000;
const POLL_INTERVAL_MS = 100;

let pollTimer: ReturnType<typeof setInterval> | null = null;
let monitorWanted = false;
let finalizing = false;
const pendingDeletes = new Map<string, { timer: ReturnType<typeof setTimeout>; path: string }>();

function newTakeId(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `take-${String(Date.now())}`;
}

function nextTakeName(takes: readonly Take[]): string {
  let number = takes.length + 1;
  for (;;) {
    const candidate = translate('takes.takeName', { number });
    if (!takes.some((t) => t.name === candidate)) return candidate;
    number += 1;
  }
}

function currentTakes(): Take[] {
  return useProjectStore.getState().project?.takes ?? [];
}

function applyTakes(backend: Backend, takes: Take[]): void {
  useProjectStore.getState().setTakes(takes);
  void refreshTakesMix(backend);
}

function takesDirCacheKey(projectId: string, filePath: string | null): string {
  return `${projectId}|${filePath ?? ''}`;
}

/** Resolves (and caches) the takes folder of the open project. */
export async function ensureTakesDir(backend: Backend): Promise<string | null> {
  const { project, filePath } = useProjectStore.getState();
  if (!project) return null;
  const key = takesDirCacheKey(project.id, filePath);
  const cached = useTakesStore.getState().takesDir;
  if (cached && useTakesStore.getState().takesDirProjectId === key) return cached;
  const dir = await backend.takesDir(project.id, filePath);
  useTakesStore.setState({ takesDir: dir, takesDirProjectId: key });
  return dir;
}

/** Pushes the current takes (with resolved paths) into the playback mixer. */
export async function refreshTakesMix(backend: Backend): Promise<void> {
  const project = useProjectStore.getState().project;
  if (!project) return;
  const dir = await ensureTakesDir(backend);
  if (!dir) return;
  const inputs: TakeMixInput[] = takeMixInputs(project.takes, dir);
  try {
    const unavailable = await backend.setTakesMix(inputs);
    useTakesStore.getState().setUnavailableIds(unavailable);
  } catch (error) {
    backend.log('warn', `set takes mix failed: ${errorForLog(error)}`);
  }
}

/** Loads a take lane envelope once per path (cached in the takes store). */
export async function ensureTakePeaks(backend: Backend, path: string): Promise<void> {
  if (useTakesStore.getState().peaksByPath[path]) return;
  try {
    const peaks = await backend.getTakePeaks(path);
    useTakesStore.getState().setPeaks(path, peaks);
  } catch (error) {
    backend.log('warn', `take peaks failed for ${path}: ${errorForLog(error)}`);
    useTakesStore.getState().setPeaks(path, []);
  }
}

function startPolling(backend: Backend): void {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    void pollRecording(backend);
  }, POLL_INTERVAL_MS);
}

function stopPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

async function pollRecording(backend: Backend): Promise<void> {
  try {
    const status = await backend.recordingStatus();
    useTakesStore.getState().setRecordingSnapshot(status);
    // Loop punch auto-stop (S13): collect the finished take right away.
    if (status.autoStopped && status.state === 'recording' && !finalizing) {
      await stopAndSaveRecording(backend);
    }
  } catch (error) {
    backend.log('warn', `recording status failed: ${errorForLog(error)}`);
  }
}

/** Opens the input meter (takes tab/transport) or closes it again. */
export async function setMonitoring(backend: Backend, enabled: boolean): Promise<void> {
  monitorWanted = enabled;
  if (enabled) {
    try {
      await backend.recordingMonitorStart();
      startPolling(backend);
      await pollRecording(backend);
    } catch (error) {
      monitorWanted = false;
      backend.log('error', `microphone monitor failed: ${errorForLog(error)}`);
      toast.error(describeError(error));
    }
    return;
  }
  if (useTakesStore.getState().recordingState === 'recording') {
    await cancelRecording(backend);
  }
  stopPolling();
  try {
    await backend.recordingMonitorStop();
  } catch (error) {
    backend.log('warn', `microphone monitor stop failed: ${errorForLog(error)}`);
  }
  useTakesStore.setState({ recordingState: 'idle', levelPeak: 0, levelRms: 0, elapsedSec: 0 });
}

/** Starts a take (playhead or loop punch) with the transport count-in. */
export async function startRecording(backend: Backend): Promise<boolean> {
  const project = useProjectStore.getState().project;
  if (!project || useTakesStore.getState().recordingState === 'recording') return false;
  const mode = useTakesStore.getState().mode;
  if (mode === 'loop') {
    const loop = useAudioStore.getState().loop;
    if (!(loop.enabled && loop.endSec > loop.startSec)) {
      toast.error(translate('takes.loopNeeded'));
      return false;
    }
  }
  const settings = useSettingsStore.getState().settings;
  const countInBars = settings.countInEnabled ? settings.countInBars : 0;
  try {
    await backend.recordingStart(mode, countInBars);
  } catch (error) {
    backend.log('error', `recording start failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
    return false;
  }
  monitorWanted = true;
  startPolling(backend);
  await pollRecording(backend);
  return true;
}

/** Stops the take, writes its WAV and adds it to the project (undoable). */
export async function stopAndSaveRecording(backend: Backend): Promise<Take | null> {
  if (finalizing) return null;
  finalizing = true;
  try {
    const dir = await ensureTakesDir(backend);
    if (!dir) return null;
    let result: RecordingResult;
    try {
      result = await backend.recordingStop(dir);
    } catch (error) {
      backend.log('error', `recording stop failed: ${errorForLog(error)}`);
      toast.error(describeError(error));
      return null;
    }
    const before = currentTakes();
    const take: Take = {
      id: newTakeId(),
      name: nextTakeName(before),
      fileName: result.fileName,
      startSec: result.startSec,
      durationSec: result.durationSec,
      sampleRate: result.sampleRate,
      channels: result.channels,
      createdAt: new Date().toISOString(),
      muted: false,
      solo: false,
      volume: 1,
      offsetMs: result.manualOffsetMs,
    };
    const after = [...before, take];
    const path = takePathInDir(dir, take.fileName);
    applyTakes(backend, after);
    useHistoryStore.getState().push({
      undoLabelKey: 'history.undoAddTake',
      redoLabelKey: 'history.redoAddTake',
      undo: () => {
        applyTakes(backend, before);
        scheduleTakeFileDelete(backend, path);
      },
      redo: () => {
        cancelScheduledDelete(path);
        applyTakes(backend, after);
      },
    });
    toast.success(translate('takes.saved', { name: take.name }));
    if (monitorWanted) await pollRecording(backend);
    return take;
  } finally {
    finalizing = false;
  }
}

/** Discards the running take (playback pauses). */
export async function cancelRecording(backend: Backend): Promise<void> {
  try {
    await backend.recordingCancel();
  } catch (error) {
    backend.log('warn', `recording cancel failed: ${errorForLog(error)}`);
  }
  await pollRecording(backend);
}

/** Toggles record/stop from the transport button and keyboard command. */
export async function toggleRecording(backend: Backend): Promise<void> {
  if (useTakesStore.getState().recordingState === 'recording') {
    await stopAndSaveRecording(backend);
  } else {
    await startRecording(backend);
  }
}

function scheduleTakeFileDelete(backend: Backend, path: string): void {
  cancelScheduledDelete(path);
  const timer = setTimeout(() => {
    pendingDeletes.delete(path);
    void backend.deleteTakeFile(path).catch((error: unknown) => {
      backend.log('warn', `delete take file failed: ${errorForLog(error)}`);
    });
  }, DELETE_GRACE_MS);
  pendingDeletes.set(path, { timer, path });
}

function cancelScheduledDelete(path: string): void {
  const pending = pendingDeletes.get(path);
  if (pending) {
    clearTimeout(pending.timer);
    pendingDeletes.delete(path);
  }
}

/** Deletes a take (undoable; the WAV follows after a grace period). */
export function deleteTake(backend: Backend, takeId: string): void {
  const before = currentTakes();
  const removed = before.find((t) => t.id === takeId);
  if (!removed) return;
  const after = before.filter((t) => t.id !== takeId);
  const dir = useTakesStore.getState().takesDir;
  const path = dir ? takePathInDir(dir, removed.fileName) : null;
  applyTakes(backend, after);
  useHistoryStore.getState().push({
    undoLabelKey: 'history.undoDeleteTake',
    redoLabelKey: 'history.redoDeleteTake',
    undo: () => {
      if (path) cancelScheduledDelete(path);
      applyTakes(backend, before);
    },
    redo: () => {
      applyTakes(backend, after);
      if (path) scheduleTakeFileDelete(backend, path);
    },
  });
  if (path) scheduleTakeFileDelete(backend, path);
}

/** Applies one take edit (mute/solo/volume/name/nudge) as an undoable entry. */
export function updateTake(
  backend: Backend,
  takeId: string,
  patch: Partial<Take>,
  options: { label?: 'edit' | 'move' } = {},
): void {
  const before = currentTakes();
  const current = before.find((t) => t.id === takeId);
  if (!current) return;
  const changed = { ...current, ...patch };
  if (JSON.stringify(changed) === JSON.stringify(current)) return;
  const after = before.map((t) => (t.id === takeId ? changed : t));
  applyTakes(backend, after);
  const move = options.label === 'move';
  useHistoryStore.getState().push({
    undoLabelKey: move ? 'history.undoMoveTake' : 'history.undoEditTake',
    redoLabelKey: move ? 'history.redoMoveTake' : 'history.redoEditTake',
    undo: () => {
      applyTakes(backend, before);
    },
    redo: () => {
      applyTakes(backend, after);
    },
  });
}

/** Nudges a take by `deltaMs` (calibration; ±10 ms buttons in the tab). */
export function nudgeTake(backend: Backend, takeId: string, deltaMs: number): void {
  const take = currentTakes().find((t) => t.id === takeId);
  if (!take) return;
  const startSec = Math.max(0, take.startSec + deltaMs / 1000);
  const appliedMs = Math.round((startSec - take.startSec) * 1000);
  updateTake(
    backend,
    takeId,
    {
      startSec,
      offsetMs: Math.max(-2000, Math.min(2000, take.offsetMs + appliedMs)),
    },
    { label: 'move' },
  );
}

/** Flushes grace-period file deletions (project close / switch). */
export function flushPendingTakeDeletes(backend: Backend): void {
  for (const [path, pending] of [...pendingDeletes]) {
    clearTimeout(pending.timer);
    pendingDeletes.delete(path);
    void backend.deleteTakeFile(path).catch((error: unknown) => {
      backend.log('warn', `delete take file failed: ${errorForLog(error)}`);
    });
  }
}

/** Moves take WAVs beside the project after Save/Save-As changed its path. */
export async function relocateTakesAfterSave(
  backend: Backend,
  previousFilePath: string | null,
): Promise<void> {
  const { project, filePath } = useProjectStore.getState();
  if (!project || project.takes.length === 0) return;
  const fromDir = await backend.takesDir(project.id, previousFilePath);
  const toDir = await backend.takesDir(project.id, filePath);
  useTakesStore.setState({
    takesDir: toDir,
    takesDirProjectId: takesDirCacheKey(project.id, filePath),
  });
  if (fromDir === toDir) return;
  const failed = await backend.moveTakeFiles(
    fromDir,
    toDir,
    project.takes.map((t) => t.fileName),
  );
  useTakesStore.getState().clearPeaks();
  if (failed.length > 0) {
    backend.log('warn', `could not move takes: ${failed.join(', ')}`);
    toast.warning(translate('takes.moveFailed'));
  }
  await refreshTakesMix(backend);
}

/** Picks the recording mode in the takes tab. */
export function setRecordingMode(mode: RecordingMode): void {
  useTakesStore.getState().setMode(mode);
}

/** Tears down polling/monitoring when the workspace unmounts. */
export async function shutdownTakes(backend: Backend): Promise<void> {
  monitorWanted = false;
  if (useTakesStore.getState().recordingState === 'recording') {
    await cancelRecording(backend);
  }
  stopPolling();
  try {
    await backend.recordingMonitorStop();
  } catch {
    // Already idle — nothing to close.
  }
  useTakesStore.getState().resetForProject();
}
