import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { resetAudioState } from '@/store/audioStore';
import { useProjectLifecycleStore } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import { WelcomeScreen } from './WelcomeScreen';

describe('WelcomeScreen', () => {
  beforeEach(() => {
    useProjectStore.getState().close();
    resetAudioState();
    useProjectLifecycleStore.setState({ recents: [], recoveries: [], prompt: null });
  });

  it('shows non-modal recovery prompt and allows discarding or restoring', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const project = createDemoProject();
    backend.seedMockRecovery(project, '/songs/Nachtlicht.lwh');
    useProjectLifecycleStore.setState({
      recoveries: [
        {
          id: project.id,
          title: project.meta.title,
          filePath: '/songs/Nachtlicht.lwh',
          savedAt: '2026-12-10T08:00:00Z',
        },
      ],
    });

    render(
      <BackendContext value={backend}>
        <WelcomeScreen />
      </BackendContext>,
    );

    expect(screen.getByText(/Restore unsaved changes from “Nachtlicht”\?/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recoveries).toHaveLength(0);
    });
  });

  it('lists recent projects with missing indicator and clears list', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const project = createDemoProject();
    backend.seedMockProjectFile('/songs/Alpha.lwh', project);
    await backend.saveProject(project, '/songs/Alpha.lwh');
    useProjectLifecycleStore.setState({
      recents: [
        {
          path: '/songs/Alpha.lwh',
          title: 'Alpha',
          modifiedAt: '2026-12-10T08:00:00Z',
          exists: true,
        },
        {
          path: '/songs/Gone.lwh',
          title: 'Gone',
          modifiedAt: '2026-12-10T07:00:00Z',
          exists: false,
        },
      ],
    });

    render(
      <BackendContext value={backend}>
        <WelcomeScreen />
      </BackendContext>,
    );

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Gone')).toBeInTheDocument();
    expect(screen.getByText('missing')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear List' }));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recents).toHaveLength(0);
    });
  });
});
