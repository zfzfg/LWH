import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/app/App';
import { BackendContext, MockBackend } from '@/lib/backend';
import { usePlatformStore } from '@/lib/platform';
import { resetCommandHistory } from '@/lib/shortcuts/command-bus';
import { openDemoProject, resetAudioState } from '@/store/audioStore';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings } from '@/store/settingsStore';

async function renderDemoApp(backend = new MockBackend()) {
  await bindSettings(backend, await backend.getSettings());
  await openDemoProject(backend);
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
  resetCommandHistory();
  resetAudioState();
  useProjectStore.getState().close();
});

describe('GridPopover (S05)', () => {
  it('edits BPM in the popover and undoes/redoes it from the keyboard', async () => {
    const user = userEvent.setup();
    await renderDemoApp();

    await user.click(screen.getByRole('button', { name: /Edit Grid/i }));
    const bpmField = await screen.findByRole('spinbutton', { name: 'Tempo' });
    fireEvent.change(bpmField, { target: { value: '100' } });
    fireEvent.blur(bpmField);
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(100);

    // Closing the popover commits the live edit as one history entry.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    });
    expect(useHistoryStore.getState().undoStack[0]?.undoLabelKey).toBe('history.undoBpm');

    await user.keyboard('{Control>}z{/Control}');
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(92);

    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(useProjectStore.getState().project?.grid?.bpm).toBe(100);
  });

  it('toggles the metronome with K and seeks bar-wise with Alt+arrows', async () => {
    const user = userEvent.setup();
    const { backend } = await renderDemoApp();

    const slider = screen.getByRole('slider', { name: 'Timeline' });
    slider.focus();
    await user.keyboard('k');
    expect(backend.getMockMetronome().enabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Metronome' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.keyboard('k');
    expect(backend.getMockMetronome().enabled).toBe(false);

    // Alt+Right jumps bar by bar (92 BPM, 4/4, downbeat at 0.52 s):
    // from 0 (pre-roll) to the first downbeat, then to bar 2.
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => {
      expect(backend.calls.some((c) => c.startsWith('playbackSeek:'))).toBe(true);
    });
    const seeks = backend.calls.filter((c) => c.startsWith('playbackSeek:'));
    expect(Number((seeks.pop() ?? '').split(':')[1])).toBeCloseTo(0.52, 2);

    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await waitFor(() => {
      const all = backend.calls.filter((c) => c.startsWith('playbackSeek:'));
      expect(Number((all.pop() ?? '').split(':')[1])).toBeCloseTo(3.128, 2);
    });
  });
});
