import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { usePlatformStore } from '@/lib/platform';
import { resetCommandHistory } from '@/lib/shortcuts/command-bus';
import { openDemoProject, resetAudioState } from '@/store/audioStore';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings } from '@/store/settingsStore';

async function renderSegmentedApp(backend = new MockBackend()) {
  await bindSettings(backend, await backend.getSettings());
  await openDemoProject(backend, { tempoMap: true });
  return {
    backend,
    ...render(
      <BackendContext value={backend}>
        <App />
      </BackendContext>,
    ),
  };
}

beforeEach(() => {
  usePlatformStore.getState().setPlatform('windows');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetCommandHistory();
  resetAudioState();
  useProjectStore.getState().close();
});

describe('TempoTrack per-segment editing (S08c)', () => {
  it('stays hidden when tempo is constant', async () => {
    const backend = new MockBackend();
    await bindSettings(backend, await backend.getSettings());
    await openDemoProject(backend, { tempoMap: false });
    render(
      <BackendContext value={backend}>
        <App />
      </BackendContext>,
    );
    expect(screen.queryByTestId('tempo-track')).toBeNull();
  });

  it('renders a BPM chip per segment and edits segment BPM live with single undo/redo', async () => {
    const user = userEvent.setup();
    const { backend } = await renderSegmentedApp();

    expect(screen.getByTestId('tempo-track')).toBeInTheDocument();
    const chip0 = screen.getByTestId('tempo-segment-chip-0');
    const chip1 = screen.getByTestId('tempo-segment-chip-1');
    expect(chip0).toHaveTextContent('104');
    expect(chip1).toHaveTextContent('92 BPM');

    // Open segment 1 popover from keyboard / click and edit its BPM.
    chip1.focus();
    await user.keyboard('{Enter}');
    const bpmField = await screen.findByRole('spinbutton', { name: 'Tempo' });
    fireEvent.change(bpmField, { target: { value: '96' } });
    fireEvent.blur(bpmField);

    // Segment 1 updates live; segment 0 keeps 104 BPM; engine stays in sync.
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(104);
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBe(96);
    expect(backend.getMockEngineGrid()?.tempoSegments[1]?.bpm).toBe(96);
    expect(chip1).toHaveTextContent('96 BPM');

    // Closing the popover commits one undo entry and restores focus to the trigger.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    });
    expect(useHistoryStore.getState().undoStack[0]?.undoLabelKey).toBe('history.undoBpm');

    // Undo restores 92 BPM; Redo reapplies 96 BPM.
    await user.keyboard('{Control>}z{/Control}');
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBe(92);
    expect(chip1).toHaveTextContent('92 BPM');

    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBe(96);
  });

  it('supports ×2, ÷2, offset nudge, tap tempo and reset-to-detected inside the segment popover', async () => {
    const user = userEvent.setup();
    await renderSegmentedApp();

    await user.click(screen.getByTestId('tempo-segment-chip-0'));
    await user.click(await screen.findByRole('button', { name: '×2' }));
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(208);
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBe(92);

    await user.click(screen.getByRole('button', { name: '÷2' }));
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(104);

    // Offset nudge shifts segment 0 startSec without shifting segment 1.
    const seg1StartBefore =
      useProjectStore.getState().project?.grid?.tempoSegments[1]?.startSec ?? 0;
    await user.click(screen.getByRole('button', { name: '10 ms' }));
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.startSec).toBeCloseTo(
      0.53,
      4,
    );
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.startSec).toBeCloseTo(
      seg1StartBefore,
      4,
    );

    // Reset restores the detected analysis values for segment 0.
    const resetBtn = screen.getByRole('button', { name: 'Reset to Detected' });
    expect(resetBtn).toBeEnabled();
    await user.click(resetBtn);
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.startSec).toBeCloseTo(
      0.52,
      4,
    );
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(104);
  });

  it('taps tempo with T for the currently open segment popover', async () => {
    const user = userEvent.setup();
    await renderSegmentedApp();

    let now = 2000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    await user.click(screen.getByTestId('tempo-segment-chip-1'));
    const doubleBtn = await screen.findByRole('button', { name: '×2' });
    doubleBtn.focus();

    await user.keyboard('t');
    now += 500;
    await user.keyboard('t');
    now += 500;
    await user.keyboard('t');
    now += 500;
    await user.keyboard('t');

    await waitFor(() => {
      expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBeCloseTo(120, 0);
    });
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(104);
  });
});
