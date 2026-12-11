import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { useProjectStore } from '@/store/projectStore';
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
});

describe('TakesTab', () => {
  it('reserves the scrollbar gutter on its root scroller', async () => {
    const { container } = render(
      <TooltipProvider>
        <BackendContext value={new MockBackend()}>
          <TakesTab />
        </BackendContext>
      </TooltipProvider>,
    );

    // Let the device-load effect settle before asserting.
    expect(await screen.findByRole('meter')).toBeInTheDocument();
    const scroller = container.firstElementChild;
    expect(scroller).toHaveClass('overflow-y-auto');
    expect(scroller).toHaveClass('lwh-scroll-gutter');
  });
});
