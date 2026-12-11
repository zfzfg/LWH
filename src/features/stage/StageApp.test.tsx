import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { usePlatformStore } from '@/lib/platform';
import { barStartSec } from '@/lib/project/types';
import { resetAudioState, useAudioStore } from '@/store/audioStore';
import { resetLoopPasses } from '@/store/loop-passes';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings, useSettingsStore } from '@/store/settingsStore';
import { StageApp } from './StageApp';

async function renderStage(withProject = true) {
  const backend = new MockBackend({ window: 'stage' });
  const project = withProject ? createDemoProject() : null;
  if (project) {
    backend.seedLoadedAudio(project.audio.durationSec);
    await backend.engineSetGrid(project.grid);
  }
  await bindSettings(backend, await backend.getSettings());
  useProjectStore.setState({ project });
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <StageApp />
      </TooltipProvider>
    </BackendContext>,
  );
  return { backend, project };
}

beforeEach(() => {
  resetAudioState();
  resetLoopPasses();
  usePlatformStore.getState().setPlatform('windows');
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
});

afterEach(() => {
  delete document.documentElement.dataset.stage;
  resetLoopPasses();
  useProjectStore.getState().close();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  resetAudioState();
});

describe('StageApp (S08)', () => {
  it('jumps a line with the toolbar buttons and to the loop start with Home while looping', async () => {
    const user = userEvent.setup();
    const { backend, project } = await renderStage(true);
    if (!project?.grid) throw new Error('demo has a grid');
    const loopStart = barStartSec(project.grid, 8);
    const loopEnd = barStartSec(project.grid, 16);
    useAudioStore.getState().applyPlaybackStatus({
      state: 'paused',
      positionSec: barStartSec(project.grid, 12),
      durationSec: project.audio.durationSec,
      loop: { startSec: loopStart, endSec: loopEnd, enabled: true },
    });

    // Home goes to the loop start (same target as the transport's to-start).
    fireEvent.keyDown(window, { key: 'Home' });
    expect(backend.calls.at(-1)).toBe(`playbackSeek:${String(loopStart)}`);

    // Previous/Next Line buttons jump by karaoke line. Unrelated async backend
    // calls (e.g. the syllable analysis) may land after the seek, so assert on
    // the calls since the click instead of on the very last one.
    await user.click(screen.getByRole('button', { name: 'Previous Line' }));
    expect(backend.calls.some((call) => call.startsWith('playbackSeek:'))).toBe(true);
    const callsBeforeNext = backend.calls.length;
    await user.click(screen.getByRole('button', { name: 'Next Line' }));
    await waitFor(() => {
      expect(
        backend.calls.slice(callsBeforeNext).some((call) => call.startsWith('playbackSeek:')),
      ).toBe(true);
    });
  });

  it('stays always dark, updates the title and shows a fallback without a project', async () => {
    await renderStage(false);
    expect(document.documentElement.hasAttribute('data-stage')).toBe(true);
    expect(screen.getByText(/Open a beat in the main window/)).toBeInTheDocument();
    await waitFor(() => {
      expect(document.title).toBe('Stage');
    });
  });

  it('handles keyboard playback, line jump, text scaling and Escape', async () => {
    const user = userEvent.setup();
    const { backend, project } = await renderStage(true);
    if (!project?.grid) throw new Error('demo has a grid');

    useAudioStore.getState().applyPlaybackStatus({
      state: 'paused',
      positionSec: 0,
      durationSec: project.audio.durationSec,
      loop: { startSec: 0, endSec: 0, enabled: false },
    });

    await waitFor(() => {
      expect(document.title).toBe('Stage – Nachtlicht');
    });

    // Space starts playback, ArrowRight jumps to the next line.
    await user.keyboard(' ');
    expect(backend.calls).toContain('playbackPlay');

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    const firstVerseStart = barStartSec(project.grid, 4);
    expect(backend.calls).toContain(`playbackSeek:${String(firstVerseStart)}`);

    // Text scale button changes stageTextScale in settings.
    await user.click(screen.getByRole('button', { name: 'Larger Text' }));
    await waitFor(() => {
      expect(useSettingsStore.getState().settings.stageTextScale).toBe(110);
    });

    // F11 toggles fullscreen; Escape exits fullscreen first instead of closing.
    await user.click(screen.getByRole('button', { name: 'Toggle Full Screen' }));
    expect(backend.calls).toContain('toggleFullscreen');

    // „Back to Song Start“ button and Home key seek to 0 without a loop.
    const callsBefore = backend.calls.length;
    await user.click(screen.getByRole('button', { name: 'Back to Song Start' }));
    expect(backend.calls.slice(callsBefore)).toContain('playbackSeek:0');
    fireEvent.keyDown(window, { key: 'Home' });
    expect(backend.calls.at(-1)).toBe('playbackSeek:0');

    // Escape closes the stage window when not fullscreen.
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    await waitFor(() => {
      expect(backend.calls).toContain('closeWindow');
    });
  });

  it('ignores key repeat for discrete shortcuts and advertises them on the buttons', async () => {
    const { backend, project } = await renderStage(true);
    if (!project?.grid) throw new Error('demo has a grid');
    useAudioStore.getState().applyPlaybackStatus({
      state: 'paused',
      positionSec: barStartSec(project.grid, 12),
      durationSec: project.audio.durationSec,
      loop: { startSec: 0, endSec: 0, enabled: false },
    });

    // A held Space key (repeat events) must not toggle playback again and again.
    fireEvent.keyDown(window, { key: ' ', repeat: true });
    expect(backend.calls.filter((call) => call === 'playbackPlay')).toHaveLength(0);
    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: ' ', repeat: true });
    fireEvent.keyDown(window, { key: ' ', repeat: true });
    expect(backend.calls.filter((call) => call === 'playbackPlay')).toHaveLength(1);

    // Same for Home: repeats do not seek.
    const seeks = () => backend.calls.filter((call) => call.startsWith('playbackSeek:')).length;
    const seeksBefore = seeks();
    fireEvent.keyDown(window, { key: 'Home', repeat: true });
    expect(seeks()).toBe(seeksBefore);

    // The stage window has no menu or shortcuts dialog, so the toolbar
    // buttons themselves carry their shortcuts for assistive tech.
    expect(screen.getByRole('button', { name: 'Back to Song Start' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Home',
    );
    expect(screen.getByRole('button', { name: 'Previous Line' })).toHaveAttribute(
      'aria-keyshortcuts',
      'ArrowLeft',
    );
    expect(screen.getByRole('button', { name: 'Play' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Space',
    );
    expect(screen.getByRole('button', { name: 'Next Line' })).toHaveAttribute(
      'aria-keyshortcuts',
      'ArrowRight',
    );
  });
});
