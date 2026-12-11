import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/app/App';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { usePlatformStore } from '@/lib/platform';
import { resetCommandHistory } from '@/lib/shortcuts/command-bus';
import { openDemoProject, resetAudioState, useAudioStore } from '@/store/audioStore';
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

  it('reflects tempo segments in GridPopover without losing segment edits unintentionally (S08c)', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    await bindSettings(backend, await backend.getSettings());
    await openDemoProject(backend, { tempoMap: true });
    render(
      <BackendContext value={backend}>
        <App />
      </BackendContext>,
    );

    const trigger = screen.getByRole('button', { name: /Edit Grid/i });
    expect(trigger).toHaveTextContent('92–104 BPM · 4/4');

    await user.click(trigger);
    const overview = await screen.findByTestId('tempo-segments');
    expect(overview).toHaveTextContent('Bars 1–4: 104 BPM');
    expect(overview).toHaveTextContent('From bar 5: 92 BPM');

    // ×2 scales every segment rather than destroying the tempo map.
    await user.click(screen.getByRole('button', { name: '×2' }));
    expect(useProjectStore.getState().project?.grid?.tempoSegments).toHaveLength(2);
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(208);
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBe(184);

    // Undo scales both back.
    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}z{/Control}');
    expect(useProjectStore.getState().project?.grid?.tempoSegments[0]?.bpm).toBe(104);
    expect(useProjectStore.getState().project?.grid?.tempoSegments[1]?.bpm).toBe(92);

    // Clicking a segment in the overview opens that segment's Timeline popover.
    await user.click(trigger);
    await user.click(await screen.findByRole('button', { name: 'From bar 5: 92 BPM' }));
    expect(await screen.findByText('From Bar 5')).toBeInTheDocument();
  });

  it('shows the analysis failure with Retry above an existing grid and retries', async () => {
    const user = userEvent.setup();
    const { backend } = await renderDemoApp();
    useAudioStore.setState({ analysisStatus: 'error' });

    await user.click(screen.getByRole('button', { name: /Edit Grid/i }));
    const failure = await screen.findByText('Tempo detection failed. Please try again.');
    expect(failure.closest('[role="alert"]')).not.toBeNull();
    // The existing grid controls stay visible below the banner.
    expect(screen.getByRole('spinbutton', { name: 'Tempo' })).toBeInTheDocument();

    const before = backend.calls.filter((c) => c === 'analyzeGrid').length;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(useAudioStore.getState().analysisStatus).not.toBe('error');
    });
    expect(backend.calls.filter((c) => c === 'analyzeGrid').length).toBeGreaterThan(before);
  });

  it('shows the analysis failure with Retry when there is no grid yet', async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    useProjectStore.getState().setGrid(null);
    useAudioStore.setState({ analysisStatus: 'error' });

    await user.click(screen.getByRole('button', { name: /Edit Grid/i }));
    const failure = await screen.findByText('Tempo detection failed. Please try again.');
    expect(failure.closest('[role="alert"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    // The no-grid hint below the banner remains.
    expect(screen.getByText(/No grid yet/)).toBeInTheDocument();
  });

  it('shows no failure banner while idle or running', async () => {
    const user = userEvent.setup();
    await renderDemoApp();

    await user.click(screen.getByRole('button', { name: /Edit Grid/i }));
    await screen.findByRole('spinbutton', { name: 'Tempo' });
    expect(screen.queryByText('Tempo detection failed. Please try again.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();

    useAudioStore.setState({
      analysisStatus: 'running',
      analysisProgress: { stage: 'computingFeatures', percent: 0 },
    });
    expect(await screen.findByText(/Finding onsets/)).toBeInTheDocument();
    expect(screen.queryByText('Tempo detection failed. Please try again.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});
