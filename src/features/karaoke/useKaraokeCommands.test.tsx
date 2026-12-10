import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Toaster } from '@/components/ui/Toaster';
import { DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { barStartSec } from '@/lib/project/types';
import { executeCommand } from '@/lib/shortcuts/command-bus';
import { installKeyboardShortcuts } from '@/lib/shortcuts/keyboard';
import { resetAudioState, seekAudioPreview, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { resetTimingSync, useTimingSyncStore } from '@/store/timing-actions';
import { useKaraokeCommands } from './useKaraokeCommands';

function Harness({ backend }: { backend: MockBackend }) {
  useKaraokeCommands(backend);
  return <Toaster />;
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

describe('useKaraokeCommands (S08)', () => {
  it('supports J, Enter and Escape during tap-to-sync while playing', () => {
    const backend = new MockBackend();
    render(<Harness backend={backend} />);
    const uninstall = installKeyboardShortcuts(() => 'windows');
    const project = useProjectStore.getState().project;
    if (!project?.grid) throw new Error('demo has a grid');

    const verseStart = barStartSec(project.grid, 4);
    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'playing',
        positionSec: verseStart + 0.1,
        durationSec: project.audio.durationSec,
        loop: { startSec: 0, endSec: 0, enabled: false },
      });
      seekAudioPreview(verseStart + 0.1);
      executeCommand('playback.recordTiming', 'ui');
    });
    expect(useTimingSyncStore.getState().active).toBe(true);

    act(() => {
      fireEvent.keyDown(document.body, { key: 'j' });
    });
    expect(useTimingSyncStore.getState().taps).toBe(1);

    act(() => {
      seekAudioPreview(verseStart + 2.5);
      fireEvent.keyDown(document.body, { key: 'Enter' });
    });
    expect(useTimingSyncStore.getState().taps).toBe(2);

    // Enter on a focused button is never stolen for tap-to-sync.
    const btn = document.createElement('button');
    document.body.append(btn);
    act(() => {
      fireEvent.keyDown(btn, { key: 'Enter' });
    });
    expect(useTimingSyncStore.getState().taps).toBe(2);
    btn.remove();

    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' });
    });
    expect(useTimingSyncStore.getState().active).toBe(false);
    expect(useProjectStore.getState().project?.sections[1]?.timing).toHaveLength(2);
    uninstall();
  });
});
