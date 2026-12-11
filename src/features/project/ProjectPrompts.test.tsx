import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, type AudioImportResult, type ProjectOpenResult } from '@/lib/backend';
import { DEFAULT_SETTINGS } from '@/lib/backend/defaults';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project } from '@/lib/project/types';
import { resetAudioState } from '@/store/audioStore';
import { useProjectLifecycleStore } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { ProjectPrompts } from './ProjectPrompts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderPrompts(backend: MockBackend) {
  return render(
    <BackendContext value={backend}>
      <ProjectPrompts />
    </BackendContext>,
  );
}

function openResult(): ProjectOpenResult {
  return {
    project: createDemoProject(),
    filePath: '/songs/Nachtlicht.lwh',
    audioStatus: 'missing',
    resolvedAudioPath: null,
    actualAudioHash: null,
  };
}

function seedUnsavedPrompt() {
  const project = createDemoProject();
  const after = vi.fn((): Promise<void> => Promise.resolve());
  useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh', dirty: true });
  useProjectLifecycleStore.getState().setPrompt({
    kind: 'unsaved',
    title: project.meta.title,
    after,
  });
  return { project, after };
}

describe('ProjectPrompts busy guards', () => {
  beforeEach(() => {
    useProjectStore.getState().close();
    resetAudioState();
    useProjectLifecycleStore.setState({ recents: [], recoveries: [], prompt: null });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } });
  });

  it('runs discard and after exactly once on double activation', async () => {
    const backend = new MockBackend();
    const gate = deferred<undefined>();
    const discardSpy = vi.spyOn(backend, 'discardRecovery').mockImplementation(() => gate.promise);
    const { after } = seedUnsavedPrompt();
    renderPrompts(backend);

    const dontSave = screen.getByRole('button', { name: /Don’t Save/ });
    fireEvent.click(dontSave);
    fireEvent.click(dontSave);

    expect(discardSpy).toHaveBeenCalledTimes(1);
    expect(dontSave).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Save$/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Cancel$/ })).toBeDisabled();

    gate.resolve(undefined);
    await waitFor(() => {
      expect(after).toHaveBeenCalledTimes(1);
    });
    expect(useProjectLifecycleStore.getState().prompt).toBeNull();
    expect(useProjectStore.getState().dirty).toBe(false);
  });

  it('ignores Save while a discard is in flight', async () => {
    const backend = new MockBackend();
    const gate = deferred<undefined>();
    vi.spyOn(backend, 'discardRecovery').mockImplementation(() => gate.promise);
    const saveSpy = vi.spyOn(backend, 'saveProject');
    const { after } = seedUnsavedPrompt();
    renderPrompts(backend);

    fireEvent.click(screen.getByRole('button', { name: /Don’t Save/ }));
    const save = screen.getByRole('button', { name: /^Save$/ });
    expect(save).toBeDisabled();

    fireEvent.click(save);
    expect(saveSpy).not.toHaveBeenCalled();

    gate.resolve(undefined);
    await waitFor(() => {
      expect(after).toHaveBeenCalledTimes(1);
    });
    expect(useProjectLifecycleStore.getState().prompt).toBeNull();
    expect(saveSpy).not.toHaveBeenCalled();
  });

  it('ignores discard while a save is in flight', async () => {
    const backend = new MockBackend();
    const gate = deferred<Project>();
    const saveSpy = vi.spyOn(backend, 'saveProject').mockImplementation(() => gate.promise);
    const discardSpy = vi.spyOn(backend, 'discardRecovery');
    const { project, after } = seedUnsavedPrompt();
    renderPrompts(backend);

    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    const dontSave = screen.getByRole('button', { name: /Don’t Save/ });
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(dontSave).toBeDisabled();

    fireEvent.click(dontSave);
    expect(discardSpy).not.toHaveBeenCalled();

    gate.resolve(project);
    await waitFor(() => {
      expect(after).toHaveBeenCalledTimes(1);
    });
    expect(useProjectLifecycleStore.getState().prompt).toBeNull();
    expect(discardSpy).not.toHaveBeenCalled();
  });

  it('leaves the unsaved prompt open when saving fails', async () => {
    const backend = new MockBackend();
    vi.spyOn(backend, 'saveProject').mockRejectedValue(new Error('disk full'));
    const { after } = seedUnsavedPrompt();
    renderPrompts(backend);

    const save = screen.getByRole('button', { name: /^Save$/ });
    fireEvent.click(save);
    expect(save).toBeDisabled();

    await waitFor(() => {
      expect(save).not.toBeDisabled();
    });
    expect(useProjectLifecycleStore.getState().prompt).toMatchObject({ kind: 'unsaved' });
    expect(after).not.toHaveBeenCalled();
  });

  it('opens the audio picker only once for repeated Locate activations', async () => {
    const backend = new MockBackend();
    const gate = deferred<string | null>();
    const pickSpy = vi.spyOn(backend, 'pickAudioFile').mockImplementation(() => gate.promise);
    useProjectLifecycleStore
      .getState()
      .setPrompt({ kind: 'missingAudio', openResult: openResult() });
    renderPrompts(backend);

    const locate = screen.getByRole('button', { name: /Locate/ });
    fireEvent.click(locate);
    fireEvent.click(locate);

    expect(pickSpy).toHaveBeenCalledTimes(1);
    expect(locate).toBeDisabled();

    gate.resolve(null);
    await waitFor(() => {
      expect(locate).not.toBeDisabled();
    });
    expect(useProjectLifecycleStore.getState().prompt).toMatchObject({ kind: 'missingAudio' });
  });

  it('keeps Cancel inert while Locate is in flight', async () => {
    const backend = new MockBackend();
    const gate = deferred<string | null>();
    vi.spyOn(backend, 'pickAudioFile').mockImplementation(() => gate.promise);
    useProjectLifecycleStore
      .getState()
      .setPrompt({ kind: 'missingAudio', openResult: openResult() });
    renderPrompts(backend);

    fireEvent.click(screen.getByRole('button', { name: /Locate/ }));
    const cancel = screen.getByRole('button', { name: /^Cancel$/ });
    expect(cancel).toBeDisabled();

    fireEvent.click(cancel);
    expect(useProjectLifecycleStore.getState().prompt).toMatchObject({ kind: 'missingAudio' });

    gate.resolve(null);
    await waitFor(() => {
      expect(cancel).not.toBeDisabled();
    });
  });

  it('resolves a hash mismatch only once on repeated activation', async () => {
    const backend = new MockBackend();
    const candidatePath = '/elsewhere/nachtlicht-beat.wav';
    const importResult: AudioImportResult = await new MockBackend().importAudio(candidatePath);
    backend.seedLoadedAudio(importResult.audio.durationSec);
    const gate = deferred<AudioImportResult>();
    const importSpy = vi.spyOn(backend, 'importAudio').mockImplementation(() => gate.promise);
    const result = openResult();
    useProjectLifecycleStore.getState().setPrompt({
      kind: 'hashMismatch',
      openResult: { ...result, audioStatus: 'hashMismatch', resolvedAudioPath: candidatePath },
      candidatePath,
    });
    renderPrompts(backend);

    const keepGrid = screen.getByRole('button', { name: 'Keep Grid' });
    const reanalyze = screen.getByRole('button', { name: 'Analyze Again' });
    act(() => {
      keepGrid.click();
      reanalyze.click();
      keepGrid.click();
    });

    expect(importSpy).toHaveBeenCalledTimes(1);

    gate.resolve(importResult);
    await waitFor(() => {
      expect(useProjectStore.getState().project).not.toBeNull();
    });
    expect(useProjectLifecycleStore.getState().prompt).toBeNull();
    expect(importSpy).toHaveBeenCalledTimes(1);
  });
});
