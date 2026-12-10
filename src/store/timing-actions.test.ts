import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { barStartSec, type Project } from '@/lib/project/types';
import { resetAudioState, seekAudioPreview, togglePlayback, useAudioStore } from './audioStore';
import { useHistoryStore } from './historyStore';
import { useProjectStore } from './projectStore';
import { useSettingsStore } from './settingsStore';
import {
  clearSectionTiming,
  nudgeLineTiming,
  removeLineOverride,
  resetTimingSync,
  startTimingSync,
  stopTimingSync,
  tapTiming,
  useTimingSyncStore,
} from './timing-actions';

function project(): Project {
  const p = useProjectStore.getState().project;
  if (!p) throw new Error('missing project');
  return p;
}

beforeEach(() => {
  resetAudioState();
  resetTimingSync();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useProjectStore.getState().open(createDemoProject());
});

afterEach(() => {
  resetTimingSync();
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useProjectStore.getState().close();
  resetAudioState();
});

describe('timing actions (S08)', () => {
  it('records tap-to-sync across lines as one undoable edit', () => {
    const grid = project().grid;
    if (!grid) throw new Error('missing grid');
    const verseStart = barStartSec(grid, project().sections[1]?.startBar ?? 0);
    useAudioStore.getState().applyPlaybackStatus({
      state: 'playing',
      positionSec: verseStart,
      durationSec: project().audio.durationSec,
      loop: { startSec: 0, endSec: 0, enabled: false },
    });
    seekAudioPreview(verseStart);

    expect(startTimingSync()).toBe(true);
    expect(useTimingSyncStore.getState()).toMatchObject({
      active: true,
      target: { sectionId: 'demo-section-2', line: 0 },
      taps: 0,
    });

    expect(tapTiming(verseStart + 0.15)).toBe(true);
    expect(useTimingSyncStore.getState().target).toEqual({ sectionId: 'demo-section-2', line: 1 });
    expect(tapTiming(verseStart + 2.4)).toBe(true);

    stopTimingSync();
    expect(useTimingSyncStore.getState().active).toBe(false);
    expect(project().sections[1]?.timing).toEqual([
      { line: 0, startSec: verseStart + 0.15 },
      { line: 1, startSec: verseStart + 2.4 },
    ]);
    expect(useHistoryStore.getState().undoStack.at(-1)?.undoLabelKey).toBe(
      'history.undoRecordTiming',
    );

    useHistoryStore.getState().undo();
    expect(project().sections[1]?.timing).toEqual([]);
    useHistoryStore.getState().redo();
    expect(project().sections[1]?.timing).toHaveLength(2);
  });

  it('adds no history entry when stopping tap-to-sync without taps', () => {
    const depth = useHistoryStore.getState().undoStack.length;
    expect(startTimingSync()).toBe(true);
    stopTimingSync();
    expect(useHistoryStore.getState().undoStack).toHaveLength(depth);
  });

  it('nudges line timing by 1/16 bar, clamps between neighbors and clears overrides', () => {
    const grid = project().grid;
    if (!grid) throw new Error('missing grid');
    const verse = project().sections[1];
    if (!verse) throw new Error('missing verse');
    const barSec = (grid.beatsPerBar * 60) / grid.bpm;

    expect(nudgeLineTiming(verse.id, 1, 2)).toBe(true);
    const nudged = project().sections[1]?.timing.find((t) => t.line === 1)?.startSec;
    expect(nudged).toBeCloseTo(barStartSec(grid, verse.startBar + 1) + barSec / 8, 6);

    // Line 0 sits at the section start, so nudging earlier is clamped to a no-op.
    expect(nudgeLineTiming(verse.id, 0, -1)).toBe(false);

    // Removing one override and clearing the section are both undoable.
    expect(nudgeLineTiming(verse.id, 2, -1)).toBe(true);
    expect(removeLineOverride(verse.id, 1)).toBe(true);
    expect(project().sections[1]?.timing.map((t) => t.line)).toEqual([2]);

    expect(clearSectionTiming(verse.id)).toBe(true);
    expect(project().sections[1]?.timing).toEqual([]);
    useHistoryStore.getState().undo();
    expect(project().sections[1]?.timing.map((t) => t.line)).toEqual([2]);
  });

  it('never moves an overflow line before line 0 when nudging', () => {
    const intro = project().sections[0];
    if (!intro) throw new Error('missing intro');
    useProjectStore.getState().setSectionLyrics(intro.id, '1\n2\n3\n4\n5');
    // Line 4 overflows past bar 4, so its start clamps inside the section, never before line 0.
    expect(nudgeLineTiming(intro.id, 4, -1)).toBe(true);
    const t4 = project().sections[0]?.timing.find((t) => t.line === 4)?.startSec ?? 0;
    const grid = project().grid;
    if (!grid) throw new Error('missing grid');
    expect(t4).toBeGreaterThan(barStartSec(grid, 0));
  });

  it('starts playback with count-in when enabled and a grid exists', async () => {
    const backend = new MockBackend();
    backend.seedLoadedAudio(project().audio.durationSec);
    await backend.engineSetGrid(project().grid);
    useAudioStore.getState().applyPlaybackStatus({
      state: 'paused',
      positionSec: 0,
      durationSec: project().audio.durationSec,
      loop: { startSec: 0, endSec: 0, enabled: false },
    });

    await togglePlayback(backend);
    expect(backend.calls.at(-1)).toBe('playbackPlay');

    await backend.playbackPause();
    useAudioStore.getState().applyPlaybackStatus({
      state: 'paused',
      positionSec: 0,
      durationSec: project().audio.durationSec,
      loop: { startSec: 0, endSec: 0, enabled: false },
    });

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, countInEnabled: true, countInBars: 2 },
    });
    await togglePlayback(backend);
    expect(backend.calls.at(-1)).toBe('playbackPlayCountIn:2');
  });
});
