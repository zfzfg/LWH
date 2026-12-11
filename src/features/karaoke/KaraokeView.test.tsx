import { Profiler } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { barStartSec, type Project } from '@/lib/project/types';
import { audioClock, resetAudioState, seekAudioPreview, useAudioStore } from '@/store/audioStore';
import { resetLoopPasses, startLoopPassTracker } from '@/store/loop-passes';
import { useSettingsStore } from '@/store/settingsStore';
import { KaraokeView } from './KaraokeView';

let project: Project;

beforeEach(() => {
  resetAudioState();
  resetLoopPasses();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  project = createDemoProject();
});

afterEach(() => {
  resetLoopPasses();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  resetAudioState();
});

function renderPreview(onRender?: () => void) {
  const backend = new MockBackend();
  const tree = (
    <BackendContext value={backend}>
      <KaraokeView variant="preview" project={project} />
    </BackendContext>
  );
  render(
    onRender ? (
      <Profiler id="karaoke" onRender={onRender}>
        {tree}
      </Profiler>
    ) : (
      tree
    ),
  );
  return backend;
}

describe('KaraokeView (S08)', () => {
  it('shows empty states without a grid or lyrics', () => {
    const backend = new MockBackend();
    const noGrid = { ...project, grid: null };
    const { rerender } = render(
      <BackendContext value={backend}>
        <KaraokeView variant="preview" project={noGrid} />
      </BackendContext>,
    );
    expect(screen.getByText(/needs a bar grid/)).toBeInTheDocument();

    const noLyrics = {
      ...project,
      sections: project.sections.map((s) => ({ ...s, lyrics: '' })),
    };
    rerender(
      <BackendContext value={backend}>
        <KaraokeView variant="preview" project={noLyrics} />
      </BackendContext>,
    );
    expect(screen.getByText(/Write lyrics into a section/)).toBeInTheDocument();
  });

  it('tracks the active line, rest bars, bar counter and word wipe without React re-renders', () => {
    const grid = project.grid;
    if (!grid) throw new Error('demo has a grid');
    const onRender = vi.fn();
    renderPreview(onRender);
    onRender.mockClear();

    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: 0,
        durationSec: project.audio.durationSec,
        loop: { startSec: 0, endSec: 0, enabled: false },
      });
    });

    const currentText = () =>
      document.querySelector('[data-k-item][data-k-state="current"]')?.textContent ?? '';
    const pastText = () =>
      document.querySelector('[data-k-item][data-k-state="past"]')?.textContent ?? '';

    // Pre-roll: no current line, header says Pre-roll, first line is upcoming.
    act(() => {
      seekAudioPreview(0.1);
    });
    expect(currentText()).toBe('');
    expect(screen.getByText('Pre-roll')).toBeInTheDocument();
    expect(document.querySelector('[data-k-state="upcoming"]')?.textContent).toContain(
      'Neonlicht im Regen',
    );

    // Mid-way through verse line 1 (bar 5): current line, bar 2 / 16, word wipe progresses.
    const bar5 = barStartSec(grid, 5);
    const bar6 = barStartSec(grid, 6);
    act(() => {
      seekAudioPreview((bar5 + bar6) / 2);
    });
    expect(screen.getByText('Strophe 1')).toBeInTheDocument();
    expect(screen.getByText('Bar 2 / 16')).toBeInTheDocument();
    expect(currentText()).toContain('ich zähl die Schritte mit');
    expect(pastText()).toContain('Neonlicht im Regen');
    const words = Array.from(
      document.querySelectorAll<HTMLElement>('[data-k-item][data-k-state="current"] [data-k-word]'),
    );
    expect(words.length).toBeGreaterThan(2);
    expect(words[0]?.style.clipPath).toBe('none');
    expect(words.at(-1)?.style.clipPath).toMatch(/^inset\(0(px)? 100% 0(px)? 0(px)?\)$/);

    // Rest bar (bar 8 in verse 1): merged rest display.
    act(() => {
      seekAudioPreview(barStartSec(grid, 8) + 0.3);
    });
    expect(currentText()).toContain('Rest · 1 bar');

    // Time updates wrote straight to the DOM without triggering React renders.
    expect(onRender).not.toHaveBeenCalled();
  });

  it('shows the song progress and seeks when a line is clicked (preview)', () => {
    const grid = project.grid;
    if (!grid) throw new Error('demo has a grid');
    const onSeekToLine = vi.fn();
    const backend = new MockBackend();
    render(
      <BackendContext value={backend}>
        <KaraokeView variant="preview" project={project} onSeekToLine={onSeekToLine} />
      </BackendContext>,
    );
    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: 0,
        durationSec: project.audio.durationSec,
        loop: { startSec: 0, endSec: 0, enabled: false },
      });
    });
    const midSong = barStartSec(grid, 20);
    act(() => {
      seekAudioPreview(midSong);
    });
    const bar = screen.getByRole('progressbar', { name: 'Song progress' });
    const expected = Math.round((midSong / project.audio.durationSec) * 100);
    expect(bar.getAttribute('aria-valuenow')).toBe(String(expected));
    expect(expected).toBeGreaterThan(0);

    const verseItem = Array.from(document.querySelectorAll<HTMLElement>('[data-k-item]')).find(
      (el) => el.textContent.includes('Neonlicht im Regen'),
    );
    const verseButton = verseItem?.querySelector('button');
    if (!verseButton) throw new Error('verse line has no seek button');
    fireEvent.click(verseButton);
    expect(onSeekToLine).toHaveBeenCalledWith(barStartSec(grid, 4));
  });

  it('shows count-in countdown and loop pass counter', () => {
    const stopPass = startLoopPassTracker();
    renderPreview();
    const grid = project.grid;
    if (!grid) throw new Error('demo has a grid');
    const start = barStartSec(grid, 4);
    const end = barStartSec(grid, 12);

    act(() => {
      audioClock.applyStatus({
        state: 'playing',
        positionSec: start,
        durationSec: project.audio.durationSec,
        loop: { startSec: start, endSec: end, enabled: true },
        countInSec: (60 / grid.bpm) * 4,
      });
      useAudioStore.getState().applyPlaybackStatus({
        state: 'playing',
        positionSec: start,
        durationSec: project.audio.durationSec,
        loop: { startSec: start, endSec: end, enabled: true },
        countInSec: (60 / grid.bpm) * 4,
      });
    });

    const countInEl = document.querySelector<HTMLElement>('.lwh-k-countin');
    expect(countInEl?.dataset.visible).toBe('true');
    expect(countInEl?.textContent).toBe('4');
    expect(screen.getByText('Pass 1')).toBeInTheDocument();

    // Pause ends count-in overlay.
    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: start,
        durationSec: project.audio.durationSec,
        loop: { startSec: start, endSec: end, enabled: true },
      });
    });
    expect(countInEl?.dataset.visible).toBe('false');
    stopPass();
  });
});
