import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { resetAudioState, useAudioStore } from './audioStore';
import { useEditorUiStore } from './editorUiStore';
import {
  clearRecentProjects,
  defaultProjectSavePath,
  discardRecoveryEntry,
  exportProjectPackage,
  locateMissingAudio,
  newProjectAction,
  openProjectAtPath,
  removeRecentProject,
  resolveAudioHashMismatch,
  restoreRecovery,
  runWithUnsavedGuard,
  saveProject,
  saveProjectAs,
  useProjectLifecycle,
  useProjectLifecycleStore,
} from './project-actions';
import { useProjectStore } from './projectStore';

describe('project-actions', () => {
  beforeEach(() => {
    useProjectStore.getState().close();
    useProjectLifecycleStore.setState({ recents: [], recoveries: [], prompt: null });
    resetAudioState();
    useEditorUiStore.setState({
      followLyrics: true,
      findOptions: { caseSensitive: false, wholeWord: false },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('computes default save path in the audio directory on first save', () => {
    const project = createDemoProject();
    expect(defaultProjectSavePath(project, null, 'lwh')).toBe('/demo/Nachtlicht.lwh');
    expect(defaultProjectSavePath(project, '/songs/custom.lwh', 'lwh')).toBe('/songs/custom.lwh');
    expect(defaultProjectSavePath(project, '/songs/custom.lwh', 'lwhz')).toBe(
      '/songs/Nachtlicht.lwhz',
    );
  });

  it('saves, clears dirty flag, records recents and restores UI state on reopen', async () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { dirty: true });
    useAudioStore.setState({ showVocalSpace: false });
    useEditorUiStore.getState().setFollowLyrics(false);
    useEditorUiStore.getState().setFindOptions({ caseSensitive: true, wholeWord: true });

    backend.setMockProjectDialogs({ saveProjectFile: '/songs/nachtlicht.lwh' });
    expect(await saveProject(backend)).toBe(true);
    expect(useProjectStore.getState().dirty).toBe(false);
    expect(useProjectStore.getState().filePath).toBe('/songs/nachtlicht.lwh');
    expect(useProjectLifecycleStore.getState().recents).toHaveLength(1);

    // Edit lyrics -> becomes dirty, save directly to same path without prompt.
    const sectionId = project.sections[1]?.id ?? '';
    useProjectStore.getState().setSectionLyrics(sectionId, 'Neue Zeile');
    expect(useProjectStore.getState().dirty).toBe(true);
    expect(await saveProject(backend)).toBe(true);
    expect(useProjectStore.getState().dirty).toBe(false);

    // Reset state, then reopen saved `.lwh` -> UI preferences return.
    useProjectStore.getState().close();
    useAudioStore.setState({ showVocalSpace: true });
    useEditorUiStore.getState().setFollowLyrics(true);
    useEditorUiStore.getState().setFindOptions({ caseSensitive: false, wholeWord: false });

    expect(await openProjectAtPath(backend, '/songs/nachtlicht.lwh')).toBe(true);
    const reopened = useProjectStore.getState().project;
    expect(reopened?.sections[1]?.lyrics).toBe('Neue Zeile');
    expect(useAudioStore.getState().showVocalSpace).toBe(false);
    expect(useEditorUiStore.getState().followLyrics).toBe(false);
    expect(useEditorUiStore.getState().findOptions).toEqual({
      caseSensitive: true,
      wholeWord: true,
    });
  });

  it('handles missing audio and hash mismatch resolution', async () => {
    const backend = new MockBackend();
    const missingProject = createDemoProject();
    backend.seedMockProjectFile('/songs/missing.lwh', missingProject, 'missing');

    expect(await openProjectAtPath(backend, '/songs/missing.lwh')).toBe(false);
    expect(useProjectLifecycleStore.getState().prompt?.kind).toBe('missingAudio');

    // Locating a file with matching hash opens directly and marks dirty.
    backend.setMockPickedFile('/moved/nachtlicht-beat.wav');
    await locateMissingAudio(backend);
    expect(useProjectLifecycleStore.getState().prompt).toBeNull();
    expect(useProjectStore.getState().project?.audio.path).toBe('/moved/nachtlicht-beat.wav');
    expect(useProjectStore.getState().dirty).toBe(true);

    // Locating a file with mismatched hash transitions to hashMismatch prompt.
    useProjectStore.getState().close();
    expect(await openProjectAtPath(backend, '/songs/missing.lwh')).toBe(false);
    backend.setMockPickedFile('/moved/mismatch-beat.wav');
    await locateMissingAudio(backend);
    expect(useProjectLifecycleStore.getState().prompt?.kind).toBe('hashMismatch');

    await resolveAudioHashMismatch(backend, 'keepGrid');
    expect(useProjectLifecycleStore.getState().prompt).toBeNull();
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(92);
  });

  it('exports and unpacks .lwhz packages into a chosen directory', async () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    useProjectStore.getState().open(project);
    backend.setMockProjectDialogs({
      savePackageFile: '/share/Nachtlicht.lwhz',
      directory: '/unpacked/Nachtlicht',
    });

    expect(await exportProjectPackage(backend)).toBe(true);
    useProjectStore.getState().close();

    expect(await openProjectAtPath(backend, '/share/Nachtlicht.lwhz')).toBe(true);
    expect(useProjectStore.getState().filePath).toBe('/unpacked/Nachtlicht/Nachtlicht.lwh');
  });

  it('guards dirty projects before closing/replacing and supports recovery', async () => {
    const backend = new MockBackend();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { dirty: true });

    const ran = vi.fn(() => Promise.resolve());
    runWithUnsavedGuard(ran);
    expect(ran).not.toHaveBeenCalled();
    expect(useProjectLifecycleStore.getState().prompt?.kind).toBe('unsaved');

    useProjectLifecycleStore.getState().setPrompt(null);
    newProjectAction(backend);
    expect(useProjectLifecycleStore.getState().prompt?.kind).toBe('unsaved');

    // Clean project closes without prompt.
    useProjectLifecycleStore.getState().setPrompt(null);
    useProjectStore.getState().setDirty(false);
    newProjectAction(backend);
    await vi.waitFor(() => {
      expect(useProjectStore.getState().project).toBeNull();
    });

    // Recovery restore marks dirty and removes snapshot; discard removes snapshot.
    backend.seedMockRecovery(project, '/songs/nachtlicht.lwh');
    await restoreRecovery(backend, project.id);
    expect(useProjectStore.getState().project?.id).toBe(project.id);
    expect(useProjectStore.getState().dirty).toBe(true);
    expect(await backend.listRecoveries()).toHaveLength(0);

    backend.seedMockRecovery(project, null);
    await discardRecoveryEntry(backend, project.id);
    expect(await backend.listRecoveries()).toHaveLength(0);

    backend.setMockProjectDialogs({ saveProjectFile: '/songs/one.lwh' });
    await saveProjectAs(backend);
    expect(useProjectLifecycleStore.getState().recents).toHaveLength(1);
    await clearRecentProjects(backend);
    expect(useProjectLifecycleStore.getState().recents).toHaveLength(0);
  });

  it('removes a single recent project via the backend and updates the store', async () => {
    const backend = new MockBackend({
      recents: [
        {
          path: '/songs/Alpha.lwh',
          title: 'Alpha',
          modifiedAt: '2026-12-10T08:00:00Z',
          exists: true,
        },
        {
          path: '/songs/Gone.lwh',
          title: 'Gone',
          modifiedAt: '2026-12-10T07:00:00Z',
          exists: false,
        },
      ],
    });
    useProjectLifecycleStore.setState({
      recents: [
        {
          path: '/songs/Alpha.lwh',
          title: 'Alpha',
          modifiedAt: '2026-12-10T08:00:00Z',
          exists: true,
        },
        {
          path: '/songs/Gone.lwh',
          title: 'Gone',
          modifiedAt: '2026-12-10T07:00:00Z',
          exists: false,
        },
      ],
    });
    const removeRecent = vi.spyOn(backend, 'removeRecent');

    await removeRecentProject(backend, '/songs/Alpha.lwh');

    expect(removeRecent).toHaveBeenCalledWith('/songs/Alpha.lwh');
    expect(useProjectLifecycleStore.getState().recents).toEqual([
      {
        path: '/songs/Gone.lwh',
        title: 'Gone',
        modifiedAt: '2026-12-10T07:00:00Z',
        exists: false,
      },
    ]);
    // The backend itself dropped the entry (mock mirrors the Rust store).
    expect(await backend.listRecents()).toEqual([
      {
        path: '/songs/Gone.lwh',
        title: 'Gone',
        modifiedAt: '2026-12-10T07:00:00Z',
        exists: false,
      },
    ]);
  });

  it('keeps the recents store unchanged and logs when removing a recent fails', async () => {
    const backend = new MockBackend();
    useProjectLifecycleStore.setState({
      recents: [
        {
          path: '/songs/Alpha.lwh',
          title: 'Alpha',
          modifiedAt: '2026-12-10T08:00:00Z',
          exists: true,
        },
      ],
    });
    vi.spyOn(backend, 'removeRecent').mockRejectedValue(new Error('boom'));
    const log = vi.spyOn(backend, 'log');

    await removeRecentProject(backend, '/songs/Alpha.lwh');

    expect(useProjectLifecycleStore.getState().recents).toHaveLength(1);
    expect(log).toHaveBeenCalledWith('error', expect.stringContaining('remove recent failed'));
  });

  it('writes a recovery snapshot during continuous typing without pauses (S13b)', () => {
    // Regression: the 30-s interval restarted with every edit, so typing
    // with gaps < 3 s never produced a recovery snapshot.
    vi.useFakeTimers();
    const backend = new MockBackend();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { filePath: '/demo/Demo.lwh' });
    const { unmount } = renderHook(() => {
      useProjectLifecycle(backend);
    });
    const sectionId = project.sections[0]?.id ?? '';
    for (let i = 0; i < 40; i += 1) {
      act(() => {
        useProjectStore.getState().setSectionLyrics(sectionId, `line ${String(i)}`);
        vi.advanceTimersByTime(1000);
      });
    }
    expect(backend.calls.filter((c) => c.startsWith('saveRecovery')).length).toBeGreaterThan(0);
    unmount();
  });

  it('keeps edits typed while a save is in flight (S13b)', async () => {
    // Regression: the store was replaced by the (older) saved snapshot and
    // `dirty` cleared, so keystrokes during the save were lost.
    const backend = new MockBackend();
    const project = createDemoProject();
    useProjectStore.getState().open(project, { filePath: '/demo/Demo.lwh', dirty: true });
    const sectionId = project.sections[0]?.id ?? '';
    const realSave = backend.saveProject.bind(backend);
    vi.spyOn(backend, 'saveProject').mockImplementation(async (snap, path) => {
      useProjectStore.getState().setSectionLyrics(sectionId, 'typed during save');
      return realSave(snap, path);
    });
    const setDirty = vi.spyOn(backend, 'setDirty');
    expect(await saveProject(backend)).toBe(true);
    const state = useProjectStore.getState();
    expect(state.project?.sections[0]?.lyrics).toBe('typed during save');
    expect(state.dirty).toBe(true);
    expect(setDirty).toHaveBeenLastCalledWith(true);
  });
});
