import { create } from 'zustand';
import { toast } from '@/components/ui/Toaster';
import { translate } from '@/i18n';
import type { Backend, UpdateInfo } from '@/lib/backend';
import { describeError, errorForLog } from '@/lib/errors';
import { saveProject } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';

/**
 * Update state of the main window (plan S15): result of the start-up or
 * manual check, the non-modal banner and the install flow. Rust holds the
 * signed update itself; this store only mirrors what the UI shows.
 */
export type UpdatePhase =
  'idle' | 'checking' | 'available' | 'downloading' | 'installing' | 'error';

interface UpdateState {
  phase: UpdatePhase;
  /** The newer version, once a check found one. */
  info: UpdateInfo | null;
  /** Download progress 0–100, `null` = size unknown. */
  progress: number | null;
  /** Translated error of the last install attempt. */
  error: string | null;
  /** „Später“: hidden for this session until a new version shows up. */
  dismissedVersion: string | null;
  /** The changelog dialog is open. */
  changelogOpen: boolean;
}

const INITIAL: UpdateState = {
  phase: 'idle',
  info: null,
  progress: null,
  error: null,
  dismissedVersion: null,
  changelogOpen: false,
};

export const useUpdateStore = create<UpdateState>(() => ({ ...INITIAL }));

/** Resets the store (tests). */
export function resetUpdateState(): void {
  useUpdateStore.setState({ ...INITIAL });
}

/** A check (here or in the settings window) found `info`. */
export function noteUpdateAvailable(info: UpdateInfo): void {
  const state = useUpdateStore.getState();
  if (state.phase === 'downloading' || state.phase === 'installing') return;
  useUpdateStore.setState({
    phase: 'available',
    info,
    error: null,
    progress: null,
    // A newer announcement than the dismissed one shows the banner again.
    dismissedVersion: state.dismissedVersion === info.version ? state.dismissedVersion : null,
  });
}

/**
 * Checks for updates. `silent` (start-up check) swallows every outcome
 * except „available“; the manual check reports each result as a toast.
 */
export async function checkForUpdates(backend: Backend, silent: boolean): Promise<void> {
  const state = useUpdateStore.getState();
  if (state.phase === 'checking' || state.phase === 'downloading' || state.phase === 'installing') {
    return;
  }
  const previous = state.phase;
  useUpdateStore.setState({ phase: 'checking' });
  try {
    const result = await backend.updateCheck();
    if (result.status === 'available' && result.update) {
      noteUpdateAvailable(result.update);
      // The manual check always shows the banner, even after „Später“.
      if (!silent) useUpdateStore.setState({ dismissedVersion: null });
      return;
    }
    useUpdateStore.setState({ phase: previous === 'available' ? 'available' : 'idle' });
    if (silent) return;
    if (result.status === 'upToDate') {
      toast.success(translate('updates.upToDate', { version: result.currentVersion }));
    } else {
      toast.info(translate('updates.notConfigured'));
    }
  } catch (error) {
    useUpdateStore.setState({ phase: previous === 'available' ? 'available' : 'idle' });
    backend.log('warn', `update check failed: ${errorForLog(error)}`);
    if (!silent) toast.error(translate('updates.checkFailed', { reason: describeError(error) }));
  }
}

/** „Später“: hides the banner for this version until the next check finds a newer one. */
export function dismissUpdateBanner(): void {
  const { info, phase } = useUpdateStore.getState();
  if (phase === 'downloading' || phase === 'installing') return;
  useUpdateStore.setState({
    dismissedVersion: info?.version ?? null,
    phase: phase === 'error' ? 'available' : phase,
    error: null,
  });
}

/**
 * Installs the pending update: saves unsaved work first (cancelling the save
 * cancels the update), then downloads with progress, verifies, installs and
 * restarts. Portable builds open the new ZIP instead.
 */
export async function installUpdate(backend: Backend): Promise<void> {
  const { info, phase } = useUpdateStore.getState();
  if (!info || phase === 'downloading' || phase === 'installing') return;
  if (info.portable) {
    try {
      await backend.updateOpenDownload();
    } catch (error) {
      toast.error(describeError(error));
    }
    return;
  }
  const project = useProjectStore.getState();
  if (project.project && project.dirty) {
    const saved = await saveProject(backend);
    if (!saved) {
      useUpdateStore.setState({ phase: 'error', error: translate('updates.saveFirst') });
      return;
    }
  }
  useUpdateStore.setState({ phase: 'downloading', progress: 0, error: null });
  try {
    await backend.updateInstall((progress) => {
      if (progress.phase === 'installing') {
        useUpdateStore.setState({ phase: 'installing', progress: 100 });
      } else {
        useUpdateStore.setState({
          progress:
            progress.total && progress.total > 0
              ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
              : null,
        });
      }
    });
  } catch (error) {
    backend.log('error', `update install failed: ${errorForLog(error)}`);
    useUpdateStore.setState({ phase: 'error', progress: null, error: describeError(error) });
  }
}

/** Whether the banner is visible. */
export function isBannerVisible(state: UpdateState): boolean {
  if (!state.info) return false;
  if (state.phase === 'downloading' || state.phase === 'installing' || state.phase === 'error') {
    return true;
  }
  return state.phase !== 'idle' && state.dismissedVersion !== state.info.version;
}

/** Opens or closes the changelog dialog. */
export function setChangelogOpen(open: boolean): void {
  useUpdateStore.setState({ changelogOpen: open });
}
