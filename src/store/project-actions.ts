import { useEffect } from 'react';
import { create } from 'zustand';
import { toast } from '@/components/ui/Toaster';
import { translate } from '@/i18n';
import type { Backend, ProjectOpenResult, RecentProjectEntry, RecoveryEntry } from '@/lib/backend';
import { describeError, errorForLog } from '@/lib/errors';
import type { Project, ProjectUiState } from '@/lib/project/types';
import {
  closeCurrentProject,
  loadAudioForSavedProject,
  pickAndImportBeat,
  useAudioStore,
} from './audioStore';
import { useEditorUiStore } from './editorUiStore';
import { useProjectStore } from './projectStore';
import {
  endTakesSession,
  ensureTakesDir,
  noteTakesSaved,
  relocateTakesAfterSave,
} from '@/features/takes/takes-actions';

const AUTOSAVE_DEBOUNCE_MS = 3000;
const AUTOSAVE_INTERVAL_MS = 30000;

export type ProjectPrompt =
  | { kind: 'unsaved'; title: string; after: () => Promise<void> }
  | { kind: 'missingAudio'; openResult: ProjectOpenResult }
  | { kind: 'hashMismatch'; openResult: ProjectOpenResult; candidatePath: string };

interface ProjectLifecycleState {
  recents: RecentProjectEntry[];
  recoveries: RecoveryEntry[];
  prompt: ProjectPrompt | null;
  setRecents: (recents: RecentProjectEntry[]) => void;
  setRecoveries: (recoveries: RecoveryEntry[]) => void;
  setPrompt: (prompt: ProjectPrompt | null) => void;
}

export const useProjectLifecycleStore = create<ProjectLifecycleState>((set) => ({
  recents: [],
  recoveries: [],
  prompt: null,
  setRecents: (recents) => {
    set({ recents });
  },
  setRecoveries: (recoveries) => {
    set({ recoveries });
  },
  setPrompt: (prompt) => {
    set({ prompt });
  },
}));

/** Builds the default save path in the directory of the audio file (plan S09). */
export function defaultProjectSavePath(
  project: Project,
  existingPath: string | null,
  extension: 'lwh' | 'lwhz',
): string {
  if (existingPath && extension === 'lwh') return existingPath;
  const baseSource = existingPath ?? project.audio.path;
  const slash = Math.max(baseSource.lastIndexOf('/'), baseSource.lastIndexOf('\\'));
  const dir = slash >= 0 ? baseSource.slice(0, slash + 1) : '';
  const cleanTitle = project.meta.title
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  const stem = cleanTitle.length > 0 ? cleanTitle : 'project';
  return `${dir}${stem}.${extension}`;
}

/** Captures the open project together with its persistent UI state (plan S09, B20). */
export function buildProjectForSave(): Project | null {
  const project = useProjectStore.getState().project;
  if (!project) return null;
  const audio = useAudioStore.getState();
  const editorUi = useEditorUiStore.getState();
  const ui: ProjectUiState = {
    showVocalSpace: audio.showVocalSpace,
    followLyrics: editorUi.followLyrics,
    loopRange: {
      startSec: audio.loop.startSec,
      endSec: audio.loop.endSec,
      enabled: audio.loop.enabled,
    },
    ...(audio.structureResult?.key ? { key: audio.structureResult.key } : {}),
    findCaseSensitive: editorUi.findOptions.caseSensitive,
    findWholeWord: editorUi.findOptions.wholeWord,
    flowTarget: editorUi.flowTarget,
  };
  return { ...project, ui };
}

export async function refreshRecents(backend: Backend): Promise<void> {
  try {
    const list = await backend.listRecents();
    useProjectLifecycleStore.getState().setRecents(list);
  } catch (error) {
    backend.log('warn', `list recents failed: ${errorForLog(error)}`);
  }
}

export async function refreshRecoveries(backend: Backend): Promise<void> {
  try {
    const list = await backend.listRecoveries();
    useProjectLifecycleStore.getState().setRecoveries(list);
  } catch (error) {
    backend.log('warn', `list recoveries failed: ${errorForLog(error)}`);
  }
}

/**
 * Applies a finished save. Edits typed while the save was in flight are kept
 * (the store is not replaced by the older snapshot) and the project stays
 * dirty – the backend cleared its own dirty flag, so it is re-sent (S13b).
 */
function applySaveResult(
  backend: Backend,
  saved: Project,
  filePath: string,
  basedOn: Project,
): void {
  useProjectStore.getState().markSaved(saved, filePath, basedOn);
  noteTakesSaved(basedOn.takes);
  if (useProjectStore.getState().dirty) {
    void backend.setDirty(true).catch(() => undefined);
  }
}

/** Saves the current project; opens Save As if it has no `.lwh` path yet. */
export async function saveProject(backend: Backend): Promise<boolean> {
  const { filePath, project: basedOn } = useProjectStore.getState();
  const snapshot = buildProjectForSave();
  if (!snapshot || !basedOn) return false;
  if (!filePath) return saveProjectAs(backend);

  try {
    const saved = await backend.saveProject(snapshot, filePath);
    applySaveResult(backend, saved, filePath, basedOn);
    await refreshRecents(backend);
    await refreshRecoveries(backend);
    toast.success(translate('project.saved'));
    return true;
  } catch (error) {
    backend.log('error', `save project failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
    return false;
  }
}

/** Prompts for a `.lwh` destination (defaulting to the audio folder) and saves. */
export async function saveProjectAs(backend: Backend): Promise<boolean> {
  const { filePath } = useProjectStore.getState();
  if (!buildProjectForSave()) return false;

  try {
    const initial = buildProjectForSave();
    if (!initial) return false;
    const defaultPath = defaultProjectSavePath(initial, filePath, 'lwh');
    const chosen = await backend.pickSaveProjectFile(
      translate('project.lwhFilterName'),
      defaultPath,
    );
    if (!chosen) return false;
    const previousFilePath = filePath;
    // Snapshot after the dialog: edits made while it was open are included.
    const basedOn = useProjectStore.getState().project;
    const snapshot = buildProjectForSave();
    if (!snapshot || !basedOn) return false;
    const saved = await backend.saveProject(snapshot, chosen);
    applySaveResult(backend, saved, chosen, basedOn);
    // Takes live beside the `.lwh` file from now on (S13).
    await relocateTakesAfterSave(backend, previousFilePath).catch(() => undefined);
    await refreshRecents(backend);
    await refreshRecoveries(backend);
    toast.success(translate('project.saved'));
    return true;
  } catch (error) {
    backend.log('error', `save project as failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
    return false;
  }
}

/** Exports the current project, its audio and optional cache as a `.lwhz` ZIP package. */
export async function exportProjectPackage(backend: Backend): Promise<boolean> {
  const { filePath } = useProjectStore.getState();
  const snapshot = buildProjectForSave();
  if (!snapshot) return false;

  try {
    const defaultPath = defaultProjectSavePath(snapshot, filePath, 'lwhz');
    const chosen = await backend.pickSavePackageFile(
      translate('project.lwhzFilterName'),
      defaultPath,
    );
    if (!chosen) return false;
    const takesDir = snapshot.takes.length > 0 ? await ensureTakesDir(backend) : null;
    await backend.exportPackage(snapshot, chosen, takesDir);
    toast.success(translate('project.packageExported'));
    return true;
  } catch (error) {
    backend.log('error', `export package failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
    return false;
  }
}

/** Runs `action` immediately or prompts first if unsaved changes exist. */
export function runWithUnsavedGuard(action: () => Promise<void>): void {
  const { project, dirty } = useProjectStore.getState();
  if (!project || !dirty) {
    void action();
    return;
  }
  useProjectLifecycleStore.getState().setPrompt({
    kind: 'unsaved',
    title: project.meta.title,
    after: action,
  });
}

/** Handles the result of opening a `.lwh`, `.lwhz` or recovery snapshot. */
export async function applyOpenedProjectResult(
  backend: Backend,
  result: ProjectOpenResult,
  options: { dirty?: boolean } = {},
): Promise<boolean> {
  if (result.audioStatus === 'ok' && result.resolvedAudioPath) {
    return loadAudioForSavedProject(backend, result.project, result.resolvedAudioPath, {
      filePath: result.filePath,
      dirty: options.dirty ?? false,
    });
  }
  if (result.audioStatus === 'hashMismatch' && result.resolvedAudioPath) {
    useProjectLifecycleStore.getState().setPrompt({
      kind: 'hashMismatch',
      openResult: result,
      candidatePath: result.resolvedAudioPath,
    });
    return false;
  }
  useProjectLifecycleStore.getState().setPrompt({
    kind: 'missingAudio',
    openResult: result,
  });
  return false;
}

/** Opens a `.lwh` project file or unpacks a `.lwhz` package into a chosen directory. */
export async function openProjectAtPath(backend: Backend, path: string): Promise<boolean> {
  try {
    let result: ProjectOpenResult;
    if (path.toLowerCase().endsWith('.lwhz')) {
      const dir = await backend.pickDirectory(translate('project.unpackTitle'));
      if (!dir) return false;
      result = await backend.openPackage(path, dir);
    } else {
      result = await backend.openProject(path);
    }
    await refreshRecents(backend);
    return await applyOpenedProjectResult(backend, result);
  } catch (error) {
    backend.log('error', `open project failed (${path}): ${errorForLog(error)}`);
    toast.error(describeError(error, path));
    return false;
  }
}

export function newProjectAction(backend: Backend): void {
  runWithUnsavedGuard(async () => {
    const current = useProjectStore.getState().project;
    if (current) {
      await backend.discardRecovery(current.id).catch(() => undefined);
      await closeCurrentProject(backend);
      await refreshRecoveries(backend);
    } else {
      await pickAndImportBeat(backend);
    }
  });
}

export function openProjectDialog(backend: Backend): void {
  runWithUnsavedGuard(async () => {
    try {
      const chosen = await backend.pickProjectFile(translate('project.openFilterName'));
      if (!chosen) return;
      await openProjectAtPath(backend, chosen);
    } catch (error) {
      backend.log('error', `open project dialog failed: ${errorForLog(error)}`);
      toast.error(describeError(error));
    }
  });
}

export function openRecentProject(backend: Backend, path: string): void {
  runWithUnsavedGuard(async () => {
    await openProjectAtPath(backend, path);
  });
}

export function importBeatGuarded(backend: Backend): void {
  runWithUnsavedGuard(async () => {
    await pickAndImportBeat(backend);
  });
}

export async function locateMissingAudio(backend: Backend): Promise<void> {
  const prompt = useProjectLifecycleStore.getState().prompt;
  if (prompt?.kind !== 'missingAudio') return;
  try {
    const picked = await backend.pickAudioFile(translate('import.dialogFilterName'));
    if (!picked) return;
    const check = await backend.checkAudioHash(picked, prompt.openResult.project.audio.hash);
    if (check.matches) {
      useProjectLifecycleStore.getState().setPrompt(null);
      await loadAudioForSavedProject(backend, prompt.openResult.project, picked, {
        filePath: prompt.openResult.filePath,
        dirty: true,
      });
    } else {
      useProjectLifecycleStore.getState().setPrompt({
        kind: 'hashMismatch',
        openResult: prompt.openResult,
        candidatePath: picked,
      });
    }
  } catch (error) {
    backend.log('error', `locate audio failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

export async function resolveAudioHashMismatch(
  backend: Backend,
  mode: 'keepGrid' | 'reanalyze',
): Promise<void> {
  const prompt = useProjectLifecycleStore.getState().prompt;
  if (prompt?.kind !== 'hashMismatch') return;
  useProjectLifecycleStore.getState().setPrompt(null);
  await loadAudioForSavedProject(backend, prompt.openResult.project, prompt.candidatePath, {
    filePath: prompt.openResult.filePath,
    dirty: true,
    reanalyze: mode === 'reanalyze',
  });
}

export async function restoreRecovery(backend: Backend, id: string): Promise<void> {
  try {
    const result = await backend.loadRecovery(id);
    const loaded = await applyOpenedProjectResult(backend, result, { dirty: true });
    if (loaded) {
      await backend.discardRecovery(id).catch(() => undefined);
      await refreshRecoveries(backend);
    }
  } catch (error) {
    backend.log('error', `restore recovery failed (${id}): ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

export async function discardRecoveryEntry(backend: Backend, id: string): Promise<void> {
  try {
    await backend.discardRecovery(id);
    await refreshRecoveries(backend);
  } catch (error) {
    backend.log('warn', `discard recovery failed: ${errorForLog(error)}`);
  }
}

export async function clearRecentProjects(backend: Backend): Promise<void> {
  try {
    const list = await backend.clearRecents();
    useProjectLifecycleStore.getState().setRecents(list);
  } catch (error) {
    backend.log('error', `clear recents failed: ${errorForLog(error)}`);
    toast.error(describeError(error));
  }
}

export async function removeRecentProject(backend: Backend, path: string): Promise<void> {
  try {
    const list = await backend.removeRecent(path);
    useProjectLifecycleStore.getState().setRecents(list);
  } catch (error) {
    backend.log('error', `remove recent failed (${path}): ${errorForLog(error)}`);
    toast.error(describeError(error, path));
  }
}

/** Writes the recovery snapshot of the open project if it has unsaved changes. */
function writeRecoverySnapshot(backend: Backend): void {
  const snap = buildProjectForSave();
  const currentPath = useProjectStore.getState().filePath;
  if (!snap || !useProjectStore.getState().dirty) return;
  void backend.saveRecovery(snap, currentPath).catch((error: unknown) => {
    backend.log('warn', `autosave recovery failed: ${errorForLog(error)}`);
  });
}

/**
 * Coordinates project dirty sync, 3 s / 30 s recovery autosave, recents,
 * OS file-open requests and unsaved-changes close prompts (plan S09).
 */
export function useProjectLifecycle(backend: Backend): void {
  const project = useProjectStore((s) => s.project);
  const filePath = useProjectStore((s) => s.filePath);
  const dirty = useProjectStore((s) => s.dirty);

  // Sync dirty flag to Rust for CloseRequested / ExitRequested guards.
  useEffect(() => {
    void backend.setDirty(dirty).catch(() => undefined);
  }, [backend, dirty]);

  // Autosave recovery snapshot: 3 s after the last change, and every 30 s
  // while dirty. The interval only restarts when the project (id) or the
  // dirty state changes – it used to restart with every edit, so continuous
  // typing without a 3-s pause never wrote a snapshot (S13b).
  const projectId = project?.id ?? null;
  useEffect(() => {
    if (!project || !dirty) return;
    const debounce = setTimeout(() => {
      writeRecoverySnapshot(backend);
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => {
      clearTimeout(debounce);
    };
  }, [backend, project, filePath, dirty]);

  useEffect(() => {
    if (!projectId || !dirty) return;
    const interval = setInterval(() => {
      writeRecoverySnapshot(backend);
    }, AUTOSAVE_INTERVAL_MS);
    return () => {
      clearInterval(interval);
    };
  }, [backend, projectId, dirty]);

  // Load recents + recovery list on startup and whenever returning to Welcome.
  useEffect(() => {
    void refreshRecents(backend);
    if (!project) {
      void refreshRecoveries(backend);
    }
  }, [backend, project]);

  useEffect(() => {
    let active = true;
    let unlistenRecents: (() => void) | undefined;
    let unlistenClose: (() => void) | undefined;
    let unlistenOpenFile: (() => void) | undefined;

    const handlePendingFile = async () => {
      const pending = await backend.takePendingOpenFile().catch(() => null);
      if (active && pending) {
        runWithUnsavedGuard(() => openProjectAtPath(backend, pending).then(() => undefined));
      }
    };

    void handlePendingFile();

    void backend
      .onRecentsChanged((entries) => {
        if (active) useProjectLifecycleStore.getState().setRecents(entries);
      })
      .then((fn) => {
        if (active) unlistenRecents = fn;
        else fn();
      });

    void backend
      .onCloseRequested(() => {
        if (!active) return;
        const current = useProjectStore.getState().project;
        if (!current || !useProjectStore.getState().dirty) {
          void endTakesSession(backend).finally(() => {
            void backend.confirmQuit();
          });
          return;
        }
        useProjectLifecycleStore.getState().setPrompt({
          kind: 'unsaved',
          title: current.meta.title,
          after: async () => {
            // Quitting skips the workspace unmount: clean up take files of
            // the discarded/saved session first (S13b).
            await endTakesSession(backend);
            await backend.confirmQuit();
          },
        });
      })
      .then((fn) => {
        if (active) unlistenClose = fn;
        else fn();
      });

    void backend
      .onOpenFile(() => {
        void handlePendingFile();
      })
      .then((fn) => {
        if (active) unlistenOpenFile = fn;
        else fn();
      });

    return () => {
      active = false;
      unlistenRecents?.();
      unlistenClose?.();
      unlistenOpenFile?.();
    };
  }, [backend]);
}
