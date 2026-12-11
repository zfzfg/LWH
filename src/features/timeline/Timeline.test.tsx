import { Profiler } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { usePlatformStore } from '@/lib/platform';
import { resetCommandHistory } from '@/lib/shortcuts/command-bus';
import { snapToBeat } from '@/lib/grid/grid-math';
import { openDemoProject, resetAudioState, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings } from '@/store/settingsStore';
import { Timeline } from './Timeline';
import { TooltipProvider } from '@/components/ui/Tooltip';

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

function mockTrackBox(el: HTMLElement, width = 1000, height = 100) {
  el.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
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

describe('Timeline & Transport interactions', () => {
  it('seeks on waveform click, keeps Space working when focused, and updates without re-renders', async () => {
    const user = userEvent.setup();
    const { backend } = await renderDemoApp();

    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    // Trigger resize measurement so width = 1000 px.
    fireEvent(window, new Event('resize'));

    const duration = useAudioStore.getState().durationSec;
    expect(duration).toBeGreaterThan(60);

    // Click at x = 250 (25 % of track).
    fireEvent.pointerDown(slider, { button: 0, clientX: 250, pointerId: 1 });
    fireEvent.pointerUp(slider, { button: 0, clientX: 250, pointerId: 1 });

    await waitFor(() => {
      expect(backend.calls.some((c) => c.startsWith('playbackSeek:'))).toBe(true);
    });
    const lastSeek = backend.calls.filter((c) => c.startsWith('playbackSeek:')).pop() ?? '';
    const seekedSec = Number(lastSeek.split(':')[1]);
    // With a grid, waveform clicks snap to the nearest beat (S05)…
    const grid = useProjectStore.getState().project?.grid;
    expect(grid).not.toBeNull();
    if (grid) expect(seekedSec).toBeCloseTo(snapToBeat(grid, duration * 0.25), 3);

    // …while Alt+click seeks freely.
    fireEvent.pointerDown(slider, { button: 0, clientX: 300, pointerId: 2, altKey: true });
    fireEvent.pointerUp(slider, { button: 0, clientX: 300, pointerId: 2, altKey: true });
    await waitFor(() => {
      const seeks = backend.calls.filter((c) => c.startsWith('playbackSeek:'));
      expect(Number((seeks.pop() ?? '').split(':')[1])).toBeCloseTo(duration * 0.3, 1);
    });

    // Space still toggles play/pause while Timeline slider holds focus.
    expect(slider).toHaveFocus();
    await user.keyboard(' ');
    expect(backend.calls).toContain('playbackPlay');
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();

    await user.keyboard(' ');
    expect(backend.calls).toContain('playbackPause');
  });

  it('creates a loop by dragging the ruler, adjusts edges by keyboard/mouse, and toggles loop', async () => {
    const user = userEvent.setup();
    const { backend } = await renderDemoApp();

    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));

    const duration = useAudioStore.getState().durationSec;
    // The ruler is the previous sibling above the section track / slider inside <section aria-label="Timeline">.
    const timelineSection = screen.getByLabelText('Timeline', { selector: 'section' });
    const ruler = timelineSection.firstElementChild as HTMLElement;
    mockTrackBox(ruler, 1000, 28);

    // Drag across ruler from 200 px (20%) to 500 px (50%).
    fireEvent.pointerDown(ruler, { button: 0, clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(ruler, { clientX: 500, pointerId: 1 });
    fireEvent.pointerUp(ruler, { clientX: 500, pointerId: 1 });

    const loopAfterDrag = useAudioStore.getState().loop;
    expect(loopAfterDrag.enabled).toBe(true);
    expect(loopAfterDrag.startSec).toBeCloseTo(duration * 0.2, 1);
    expect(loopAfterDrag.endSec).toBeCloseTo(duration * 0.5, 1);

    // Loop edge handles are keyboard-accessible sliders.
    const startHandle = await screen.findByRole('slider', { name: 'Loop Start' });
    const endHandle = screen.getByRole('slider', { name: 'Loop End' });
    startHandle.focus();
    await user.keyboard('{ArrowRight}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(loopAfterDrag.startSec + 0.5, 1);

    // Drag end handle right by 100 px (+10 % of duration).
    fireEvent.pointerDown(endHandle, { button: 0, clientX: 500, pointerId: 2 });
    fireEvent.pointerMove(endHandle, { clientX: 600, pointerId: 2 });
    fireEvent.pointerUp(endHandle, { clientX: 600, pointerId: 2 });
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(duration * 0.6, 1);

    // Go to Start jumps to loop start when looping is active.
    await user.click(screen.getByRole('button', { name: 'Go to Start' }));
    const seekCalls = backend.calls.filter((c) => c.startsWith('playbackSeek:'));
    expect(Number((seekCalls.pop() ?? '').split(':')[1])).toBeCloseTo(
      useAudioStore.getState().loop.startSec,
      1,
    );

    // Ctrl+L toggles loop off while preserving boundaries.
    await user.keyboard('{Control>}l{/Control}');
    expect(useAudioStore.getState().loop.enabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Loop' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('supports keyboard seeking, I/O loop points, zooming, horizontal pan, and volume/mute', async () => {
    const user = userEvent.setup();
    const { backend } = await renderDemoApp();

    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));

    slider.focus();
    await user.keyboard('{ArrowRight}');
    expect(useAudioStore.getState().playbackState).toBe('paused');
    expect(backend.calls.some((c) => c === 'playbackSeek:1')).toBe(true);

    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(backend.calls.some((c) => c === 'playbackSeek:6')).toBe(true);

    // Set loop start via I and move right + set loop end via O.
    await user.keyboard('i');
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    await user.keyboard('o');
    expect(useAudioStore.getState().loop.enabled).toBe(true);
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(6, 1);
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(11, 1);

    // Zoom in enables Zoom Out & Show Whole Song.
    const zoomInBtn = screen.getByRole('button', { name: 'Zoom In Timeline' });
    const zoomOutBtn = screen.getByRole('button', { name: 'Zoom Out Timeline' });
    const fitBtn = screen.getByRole('button', { name: 'Show Whole Song' });
    expect(zoomOutBtn).toBeDisabled();
    expect(fitBtn).toBeDisabled();

    await user.click(zoomInBtn);
    expect(zoomOutBtn).toBeEnabled();
    expect(fitBtn).toBeEnabled();

    // Horizontal wheel scroll pauses Follow Playhead; clicking Play resumes it.
    const timelineSection = screen.getByLabelText('Timeline', { selector: 'section' });
    fireEvent.wheel(timelineSection, { deltaX: 120, deltaY: 0 });
    expect(useAudioStore.getState().followPausedByScroll).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(useAudioStore.getState().followPausedByScroll).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Pause' }));

    await user.click(fitBtn);
    expect(zoomOutBtn).toBeDisabled();

    // Mute button toggles volume between 0 and previous level.
    const muteBtn = screen.getByRole('button', { name: 'Mute' });
    await user.click(muteBtn);
    expect((await backend.getSettings()).audioVolume).toBe(0);
    expect(backend.getMockVolume()).toBe(0);

    const unmuteBtn = screen.getByRole('button', { name: 'Unmute' });
    await user.click(unmuteBtn);
    expect((await backend.getSettings()).audioVolume).toBe(100);
    expect(backend.getMockVolume()).toBe(1);
  });

  it('alt-dragging the ruler shifts the grid as one undoable edit (S05)', async () => {
    await renderDemoApp();
    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));

    const duration = useAudioStore.getState().durationSec;
    const timelineSection = screen.getByLabelText('Timeline', { selector: 'section' });
    const ruler = timelineSection.firstElementChild as HTMLElement;
    mockTrackBox(ruler, 1000, 28);

    const origin = useProjectStore.getState().project?.grid?.firstDownbeatSec ?? 0;
    fireEvent.pointerDown(ruler, { button: 0, clientX: 200, pointerId: 1, altKey: true });
    fireEvent.pointerMove(ruler, { clientX: 210, pointerId: 1, altKey: true });
    fireEvent.pointerUp(ruler, { clientX: 210, pointerId: 1, altKey: true });

    const shifted = useProjectStore.getState().project?.grid?.firstDownbeatSec ?? 0;
    expect(shifted).toBeCloseTo(origin + duration * 0.01, 1);
    const { useHistoryStore } = await import('@/store/historyStore');
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    expect(useHistoryStore.getState().undoStack[0]?.undoLabelKey).toBe('history.undoShift');

    const user = userEvent.setup();
    await user.keyboard('{Control>}z{/Control}');
    expect(useProjectStore.getState().project?.grid?.firstDownbeatSec).toBeCloseTo(origin, 3);
  });

  it('alt-dragging moves every tempo segment of a tempo map along (S06c)', async () => {
    await renderDemoApp();
    const grid = useProjectStore.getState().project?.grid;
    if (!grid) throw new Error('demo grid missing');
    useProjectStore.getState().setGrid({
      ...grid,
      tempoSegments: [
        { startBar: 0, bpm: grid.bpm, startSec: grid.firstDownbeatSec },
        { startBar: 8, bpm: 80, startSec: 30 },
      ],
    });
    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));
    const duration = useAudioStore.getState().durationSec;
    const timelineSection = screen.getByLabelText('Timeline', { selector: 'section' });
    const ruler = timelineSection.firstElementChild as HTMLElement;
    mockTrackBox(ruler, 1000, 28);

    fireEvent.pointerDown(ruler, { button: 0, clientX: 200, pointerId: 1, altKey: true });
    fireEvent.pointerMove(ruler, { clientX: 210, pointerId: 1, altKey: true });
    fireEvent.pointerUp(ruler, { clientX: 210, pointerId: 1, altKey: true });

    const shifted = useProjectStore.getState().project?.grid;
    expect(shifted?.tempoSegments[1]?.startSec).toBeCloseTo(30 + duration * 0.01, 1);
    expect(shifted?.tempoSegments[0]?.startSec).toBeCloseTo(shifted?.firstDownbeatSec ?? -1, 6);
  });

  it('updates playhead transform and played clip without React re-renders during playback', async () => {
    const backend = new MockBackend();
    await bindSettings(backend, await backend.getSettings());
    await openDemoProject(backend);
    const project = useProjectStore.getState().project;
    expect(project).not.toBeNull();
    if (!project) return;

    const onRender = vi.fn();
    render(
      <BackendContext value={backend}>
        <TooltipProvider>
          <Profiler id="timeline" onRender={onRender}>
            <Timeline project={project} height={168} />
          </Profiler>
        </TooltipProvider>
      </BackendContext>,
    );

    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));

    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'playing',
        positionSec: 1,
        durationSec: project.audio.durationSec,
        loop: { startSec: 0, endSec: project.audio.durationSec, enabled: false },
      });
    });
    const rendersAtPlayStart = onRender.mock.calls.length;

    act(() => {
      for (let i = 1; i <= 20; i++) {
        useAudioStore.getState().applyPlaybackStatus({
          state: 'playing',
          positionSec: 1 + i * 0.5,
          durationSec: project.audio.durationSec,
          loop: { startSec: 0, endSec: project.audio.durationSec, enabled: false },
        });
      }
    });

    expect(onRender).toHaveBeenCalledTimes(rendersAtPlayStart);
  });

  it('hides section labels that would truncate to a single letter at narrow widths', async () => {
    await renderDemoApp();
    const slider = screen.getByRole('slider', { name: 'Timeline' });
    const track = screen.getByTestId('section-track');

    // Wide timeline: the Intro block is ~55 px at 1000 px, so its label shows.
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      expect(within(track).getByText('Intro')).toBeInTheDocument();
    });

    // Narrow timeline (e.g. 200 % UI scale): the block shrinks below the
    // label minimum — the visible label disappears, but the block stays
    // accessible by its aria-label.
    mockTrackBox(slider, 160);
    fireEvent(window, new Event('resize'));
    await waitFor(() => {
      expect(within(track).queryByText('Intro')).not.toBeInTheDocument();
    });
    expect(within(track).getByRole('button', { name: 'Section Intro' })).toBeInTheDocument();
  });

  it('moves loop edges by 10 s with PageUp/PageDown, clamped to the loop span', async () => {
    const user = userEvent.setup();
    await renderDemoApp();
    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));
    const duration = useAudioStore.getState().durationSec;
    expect(duration).toBeGreaterThan(60);

    // Create a wide loop by dragging the ruler (20 % → 50 %), as in the test above.
    const timelineSection = screen.getByLabelText('Timeline', { selector: 'section' });
    const ruler = timelineSection.firstElementChild as HTMLElement;
    mockTrackBox(ruler, 1000, 28);
    fireEvent.pointerDown(ruler, { button: 0, clientX: 200, pointerId: 1 });
    fireEvent.pointerMove(ruler, { clientX: 500, pointerId: 1 });
    fireEvent.pointerUp(ruler, { clientX: 500, pointerId: 1 });

    const loop0 = useAudioStore.getState().loop;
    expect(loop0.enabled).toBe(true);
    // Guard: the ±10 s page step must fit inside the dragged loop span.
    expect(loop0.endSec - loop0.startSec).toBeGreaterThan(21);

    // Deterministic range reset for the clamp cases below (min span is 0.05 s).
    const resetLoop = () => {
      act(() => {
        useAudioStore.getState().applyPlaybackStatus({
          state: 'paused',
          positionSec: 0,
          durationSec: duration,
          loop: { startSec: 20, endSec: 50, enabled: true },
        });
      });
    };

    const startHandle = await screen.findByRole('slider', { name: 'Loop Start' });
    startHandle.focus();
    await user.keyboard('{PageUp}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(loop0.startSec + 10, 3);
    await user.keyboard('{PageDown}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(loop0.startSec, 3);
    await user.keyboard('{PageDown}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(loop0.startSec - 10, 3);

    // Same direction convention on the end handle: PageDown decreases, PageUp increases.
    const endHandle = screen.getByRole('slider', { name: 'Loop End' });
    endHandle.focus();
    await user.keyboard('{PageDown}');
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(loop0.endSec - 10, 3);
    await user.keyboard('{PageUp}');
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(loop0.endSec, 3);

    // Start clamps at endSec − minSpan …
    resetLoop();
    startHandle.focus();
    for (let i = 0; i < 4; i++) await user.keyboard('{PageUp}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(50 - 0.05, 3);

    // … and at 0.
    for (let i = 0; i < 10; i++) await user.keyboard('{PageDown}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(0, 3);

    // End clamps at the song duration …
    resetLoop();
    endHandle.focus();
    for (let i = 0; i < 20; i++) await user.keyboard('{PageUp}');
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(duration, 3);

    // … and at startSec + minSpan.
    for (let i = 0; i < 20; i++) await user.keyboard('{PageDown}');
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(20 + 0.05, 3);

    // Home/End behavior on the edges is unchanged.
    resetLoop();
    startHandle.focus();
    await user.keyboard('{Home}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(0, 3);
    resetLoop();
    startHandle.focus();
    await user.keyboard('{End}');
    expect(useAudioStore.getState().loop.startSec).toBeCloseTo(50 - 0.05, 3);
    resetLoop();
    endHandle.focus();
    await user.keyboard('{Home}');
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(20 + 0.05, 3);
    resetLoop();
    endHandle.focus();
    await user.keyboard('{End}');
    expect(useAudioStore.getState().loop.endSec).toBeCloseTo(duration, 3);
  });

  it('exposes keyboard hints via aria-describedby on the timeline and loop-edge sliders', async () => {
    await renderDemoApp();
    const slider = screen.getByRole('slider', { name: 'Timeline' });
    mockTrackBox(slider, 1000);
    fireEvent(window, new Event('resize'));
    const duration = useAudioStore.getState().durationSec;

    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: 0,
        durationSec: duration,
        loop: { startSec: 20, endSec: 50, enabled: true },
      });
    });

    const describedBy = slider.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const hint = describedBy ? document.getElementById(describedBy) : null;
    expect(hint?.textContent.trim().length).toBeGreaterThan(0);
    expect(hint?.textContent).toMatch(/Page Up/);
    expect(hint?.textContent).toMatch(/loop/i);

    const startHandle = await screen.findByRole('slider', { name: 'Loop Start' });
    const endHandle = screen.getByRole('slider', { name: 'Loop End' });
    const startDesc = startHandle.getAttribute('aria-describedby');
    const endDesc = endHandle.getAttribute('aria-describedby');
    expect(startDesc).toBeTruthy();
    // Both edges share one hint element, distinct from the main slider hint.
    expect(endDesc).toBe(startDesc);
    expect(startDesc).not.toBe(describedBy);
    const withEdgeHintId = Array.from(document.querySelectorAll('[id]')).filter(
      (el) => el.id === startDesc,
    );
    expect(withEdgeHintId).toHaveLength(1);
    const edgeHint = startDesc ? document.getElementById(startDesc) : null;
    expect(edgeHint?.textContent.trim().length).toBeGreaterThan(0);
    expect(edgeHint?.textContent).toMatch(/Page Up/);
  });
});
