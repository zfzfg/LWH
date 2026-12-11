import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { usePlatformStore } from '@/lib/platform';
import { useCommandBus } from '@/lib/shortcuts/command-bus';
import { resetAudioState, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { sectionTimeRange } from '@/store/structure-actions';
import { TransportBar } from './TransportBar';

function renderTransportBar() {
  const backend = new MockBackend();
  const project = createDemoProject();
  useProjectStore.getState().open(project);
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <TransportBar project={project} />
      </TooltipProvider>
    </BackendContext>,
  );
  return { backend, project };
}

function loopSectionButton(): HTMLElement {
  return screen.getByRole('button', { name: /loop\s*section/i });
}

beforeEach(() => {
  resetAudioState();
  usePlatformStore.getState().setPlatform('windows');
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
});

describe('TransportBar loop-section button', () => {
  it('is disabled while the playback.loopSection command is unavailable', () => {
    renderTransportBar();

    expect(loopSectionButton()).toBeDisabled();
  });

  it('executes playback.loopSection on click when the command is available', async () => {
    const run = vi.fn();
    useCommandBus.getState().register('playback.loopSection', { run });
    renderTransportBar();

    const button = loopSectionButton();
    expect(button).toBeEnabled();
    await userEvent.setup().click(button);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('is pressed only when the active loop equals the selected section range', () => {
    const { project } = renderTransportBar();
    const hook = project.sections[2];
    const intro = project.sections[0];
    if (!hook || !intro) throw new Error('demo sections missing');
    const hookRange = sectionTimeRange(project, hook);
    const introRange = sectionTimeRange(project, intro);
    if (!hookRange || !introRange) throw new Error('demo grid missing');

    act(() => {
      useProjectStore.setState({ selectedSectionId: hook.id });
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: 0,
        durationSec: project.audio.durationSec,
        loop: { ...introRange, enabled: true },
      });
    });
    expect(loopSectionButton()).toHaveAttribute('aria-pressed', 'false');

    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: 0,
        durationSec: project.audio.durationSec,
        loop: { ...hookRange, enabled: true },
      });
    });
    expect(loopSectionButton()).toHaveAttribute('aria-pressed', 'true');
  });
});
