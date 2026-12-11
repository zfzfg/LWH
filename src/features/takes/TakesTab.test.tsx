import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { TakesTab } from './TakesTab';

// The recording/mix actions are covered by takes-actions.test.ts; here they
// are stubbed so the render test stays free of poll timers and device I/O.
vi.mock('./takes-actions', () => ({
  cancelRecording: vi.fn(),
  deleteTake: vi.fn(),
  nudgeTake: vi.fn(),
  refreshTakesMix: vi.fn().mockResolvedValue(undefined),
  setMonitoring: vi.fn().mockResolvedValue(undefined),
  setRecordingMode: vi.fn(),
  startRecording: vi.fn(),
  stopAndSaveRecording: vi.fn(),
  updateTake: vi.fn(),
}));

beforeEach(() => {
  // The tab only mounts inside the workspace, i.e. with a project open.
  const project = createDemoProject();
  project.takes = [];
  useProjectStore.getState().open(project, { filePath: '/demo/Demo.lwh' });
  useSettingsStore.setState({
    settings: { ...DEFAULT_SETTINGS, tipsEnabled: true, dismissedTips: [] },
  });
});

function renderTab() {
  return render(
    <TooltipProvider>
      <BackendContext value={new MockBackend()}>
        <TakesTab />
      </BackendContext>
    </TooltipProvider>,
  );
}

const TAKES_TIP = /in a loop or from the playhead|im Loop oder ab dem Playhead/;

describe('TakesTab', () => {
  it('reserves the scrollbar gutter on its root scroller', async () => {
    const { container } = renderTab();

    // Let the device-load effect settle before asserting.
    expect(await screen.findByRole('meter')).toBeInTheDocument();
    const scroller = container.firstElementChild;
    expect(scroller).toHaveClass('overflow-y-auto');
    expect(scroller).toHaveClass('lwh-scroll-gutter');
  });

  it('shows the takes-record tip until dismissed', async () => {
    const user = userEvent.setup();
    renderTab();

    expect(await screen.findByRole('meter')).toBeInTheDocument();
    expect(await screen.findByText(TAKES_TIP)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Dismiss Tip|Tipp schließen/ }));

    expect(useSettingsStore.getState().settings.dismissedTips).toContain('takes-record');
    expect(screen.queryByText(TAKES_TIP)).not.toBeInTheDocument();
  });

  it('hides the takes-record tip while tips are off or after dismissal', async () => {
    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, tipsEnabled: false, dismissedTips: [] },
    });
    const view = renderTab();
    expect(await screen.findByRole('meter')).toBeInTheDocument();
    expect(screen.queryByText(TAKES_TIP)).not.toBeInTheDocument();
    view.unmount();

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, tipsEnabled: true, dismissedTips: ['takes-record'] },
    });
    renderTab();
    expect(await screen.findByRole('meter')).toBeInTheDocument();
    expect(screen.queryByText(TAKES_TIP)).not.toBeInTheDocument();
  });
});
