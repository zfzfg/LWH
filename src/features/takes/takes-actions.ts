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

const POLL_INTERVAL_MS = 100;

let pollTimer: ReturnType<typeof setInterval> | null = null;
let monitorWanted = false;
let finalizing = false;

/**
 * Take files of the open project (S13b). WAVs are never deleted while the
 * project is open – Undo/Redo of "add take"/"delete take" always finds them.
 * When the project closes, files this session recorded or removed are
 * deleted only if the last *saved* version does not reference them; a timer
 * used to delete them after 8 s even though the saved `.lwh` still needed
 * them ("Don't save" then lost a saved take).
 */
interface TakesSession {
  projectId: string;
  dir: string | null;
  /** File names the last opened/saved version references. */
  saved: Set<string>;
  /** File names recorded or removed during this session. */
  touched: Set<string>;
}

let session: TakesSession | null = null;

/** Starts tracking take files for the project that was just opened. */
export function beginTakesSession(projectId: string, takes: readonly Take[]): void {
  session = {
    projectId,
    dir: null,
    saved: new Set(takes.map((t) => t.fileName)),
    touched: new Set(),
  };
}

/**
 * Records which takes the file on disk now references (after Save/Save As);
 * defaults to the takes of the open project.
 */
export function noteTakesSaved(savedTakes?: readonly Take[]): void {
  const project = useProjectStore.getState().project;
  if (!session || session.projectId !== project?.id) return;
  session.saved = new Set((savedTakes ?? project.takes).map((t) => t.fileName));
}

function touchTakeFile(fileName: string): void {
  session?.touched.add(fileName);
}

/**
 * Ends the take session: deletes WAVs that were recorded or removed in this
 * session and that the saved project does not reference. Safe to call twice.
 */
export async function endTakesSession(backend: Backend): Promise<void> {
  const ending = session;
  session = null;
  if (!ending?.dir) return;
  const orphaned = [...ending.touched].filter((name) => !ending.saved.has(name));
  await Promise.all(
    orphaned.map((name) =>
      backend.deleteTakeFile(takePathInDir(ending.dir ?? '', name)).catch((error: unknown) => {
        backend.log('warn', `delete take file failed: ${errorForLog(error)}`);
      }),
    ),
  );
}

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
  if (session?.projectId === project.id) session.dir = dir;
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

/**
 * Opens the input meter while the takes tab is visible, or closes it again
 * (S13b: the microphone used to open with every project – OS "microphone in
 * use" indicator and the macOS permission prompt without any intent to
 * record). Closing the tab never ends a running take: the stream then stays
 * open until the take is stopped or cancelled.
 */
export async function setMonitoring(backend: Backend, enabled: boolean): Promise<void> {
  monitorWanted = enabled;
  if (enabled) {
    try {
      await backend.recordingMonitorStart();
      useTakesStore.setState({ monitorError: null });
      startPolling(backend);
      await pollRecording(backend);
    } catch (error) {
      monitorWanted = false;
      backend.log('warn', `microphone monitor failed: ${errorForLog(error)}`);
      // Shown inline in the takes tab; a toast on every tab visit would nag.
      useTakesStore.setState({ monitorError: error });
    }
    return;
  }
  if (useTakesStore.getState().recordingState === 'recording') return;
  await closeMonitor(backend);
}

async function closeMonitor(backend: Backend): Promise<void> {
  stopPolling();
  try {
    await backend.recordingMonitorStop();
  } catch (error) {
    backend.log('warn', `microphone monitor stop failed: ${errorForLog(error)}`);
  }
  useTakesStore.setState({ recordingState: 'idle', levelPeak: 0, levelRms: 0, elapsedSec: 0 });
}

/** After a take ended: close the input again unless the tab still shows the meter. */
async function afterTakeEnded(backend: Backend): Promise<void> {
  if (monitorWanted) {
    await pollRecording(backend);
  } else {
    await closeMonitor(backend);
  }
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
  useTakesStore.setState({ monitorError: null });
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
      await afterTakeEnded(backend);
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
    touchTakeFile(take.fileName);
    applyTakes(backend, after);
    useHistoryStore.getState().push({
      undoLabelKey: 'history.undoAddTake',
      redoLabelKey: 'history.redoAddTake',
      undo: () => {
        applyTakes(backend, before);
      },
      redo: () => {
        applyTakes(backend, after);
      },
    });
    toast.success(translate('takes.saved', { name: take.name }));
    await afterTakeEnded(backend);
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
  await afterTakeEnded(backend);
}

/** Toggles record/stop from the transport button and keyboard command. */
export async function toggleRecording(backend: Backend): Promise<void> {
  if (useTakesStore.getState().recordingState === 'recording') {
    await stopAndSaveRecording(backend);
  } else {
    await startRecording(backend);
  }
}

/**
 * Deletes a take (undoable). The WAV stays until the project closes and is
 * removed then only if the saved version no longer references it (S13b).
 */
export function deleteTake(backend: Backend, takeId: string): void {
  const before = currentTakes();
  const removed = before.find((t) => t.id === takeId);
  if (!removed) return;
  const after = before.filter((t) => t.id !== takeId);
  touchTakeFile(removed.fileName);
  applyTakes(backend, after);
  useHistoryStore.getState().push({
    undoLabelKey: 'history.undoDeleteTake',
    redoLabelKey: 'history.redoDeleteTake',
    undo: () => {
      applyTakes(backend, before);
    },
    redo: () => {
      applyTakes(backend, after);
    },
  });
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

/** Moves (first save) or copies (Save As) take WAVs beside the new project path. */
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
  if (session?.projectId === project.id) session.dir = toDir;
  if (fromDir === toDir) return;
  // First save (app data → beside the project) moves the WAVs; Save As of an
  // already saved project copies them so the original `.lwh` keeps its takes.
  const keepSource = previousFilePath !== null;
  const failed = await backend.moveTakeFiles(
    fromDir,
    toDir,
    project.takes.map((t) => t.fileName),
    keepSource,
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
