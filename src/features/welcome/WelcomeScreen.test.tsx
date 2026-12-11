import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext } from '@/lib/backend';
import { DEFAULT_SETTINGS } from '@/lib/backend/defaults';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { resetAudioState } from '@/store/audioStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useProjectLifecycleStore } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import { WelcomeScreen } from './WelcomeScreen';

function recoveryProject(id: string, title: string) {
  const project = createDemoProject();
  return { ...project, id, meta: { ...project.meta, title } };
}

async function seedTwoRecoveries(backend: MockBackend) {
  const older = recoveryProject('older-recovery', 'Older Song');
  const newest = recoveryProject('newest-recovery', 'Newest Song');
  backend.seedMockRecovery(older, '/songs/Older Song.lwh');
  // Distinct savedAt so the backend refresh keeps the newest entry first.
  await new Promise((resolve) => setTimeout(resolve, 5));
  backend.seedMockRecovery(newest, '/songs/Newest Song.lwh');
  useProjectLifecycleStore.setState({
    recoveries: [
      {
        id: newest.id,
        title: newest.meta.title,
        filePath: '/songs/Newest Song.lwh',
        savedAt: '2026-12-10T12:00:00Z',
      },
      {
        id: older.id,
        title: older.meta.title,
        filePath: '/songs/Older Song.lwh',
        savedAt: '2026-12-09T12:00:00Z',
      },
    ],
  });
  return { newest, older };
}

function nthButton(buttons: HTMLElement[], index: number): HTMLElement {
  const button = buttons[index];
  if (!button) throw new Error(`Expected a button at index ${index}`);
  return button;
}

function renderWelcome(backend: MockBackend) {
  return render(
    <TooltipProvider>
      <BackendContext value={backend}>
        <WelcomeScreen />
      </BackendContext>
    </TooltipProvider>,
  );
}

describe('WelcomeScreen', () => {
  beforeEach(() => {
    useProjectStore.getState().close();
    resetAudioState();
    useProjectLifecycleStore.setState({ recents: [], recoveries: [], prompt: null });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } });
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

    renderWelcome(backend);

    expect(screen.getByText(/Restore unsaved changes from “Nachtlicht”\?/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Discard/ }));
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

    renderWelcome(backend);

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Gone')).toBeInTheDocument();
    expect(screen.getByText('missing')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear List' }));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recents).toHaveLength(0);
    });
  });

  it('removes exactly the clicked existing recent row', async () => {
    const user = userEvent.setup();
    const recents = [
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
    ];
    const backend = new MockBackend({ recents });
    useProjectLifecycleStore.setState({ recents });

    renderWelcome(backend);

    await user.click(screen.getByRole('button', { name: 'Remove "Alpha" from the list' }));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recents.map((r) => r.path)).toEqual([
        '/songs/Gone.lwh',
      ]);
    });
    expect(screen.queryByText('Alpha')).not.toBeInTheDocument();
    expect(screen.getByText('Gone')).toBeInTheDocument();
  });

  it('removes exactly the clicked missing recent row', async () => {
    const user = userEvent.setup();
    const recents = [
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
    ];
    const backend = new MockBackend({ recents });
    useProjectLifecycleStore.setState({ recents });

    renderWelcome(backend);

    await user.click(screen.getByRole('button', { name: 'Remove "Gone" from the list' }));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recents.map((r) => r.path)).toEqual([
        '/songs/Alpha.lwh',
      ]);
    });
    expect(screen.queryByText('Gone')).not.toBeInTheDocument();
    expect(screen.getByText('Alpha')).toBeInTheDocument();
  });

  it('moves focus to the recents heading after removing a row', async () => {
    const user = userEvent.setup();
    const recents = [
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
    ];
    const backend = new MockBackend({ recents });
    useProjectLifecycleStore.setState({ recents });

    renderWelcome(backend);

    const heading = screen.getByRole('heading', { name: 'Recent Projects' });
    await user.click(screen.getByRole('button', { name: 'Remove "Alpha" from the list' }));
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });

  it('renders a missing recent as a non-interactive row while existing recents stay buttons', () => {
    const backend = new MockBackend();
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

    renderWelcome(backend);

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    // The open button's accessible name carries the path; the remove button
    // (named after the title only) does not match this pattern.
    expect(screen.getByRole('button', { name: /\/songs\/Alpha\.lwh/ })).toBeInTheDocument();
    expect(screen.getByText('Gone')).toBeInTheDocument();
    expect(screen.getByText('/songs/Gone.lwh')).toBeInTheDocument();
    expect(screen.getByText('missing')).toBeInTheDocument();
    // The missing row itself stays non-interactive (its title sits outside
    // any button); only its separate remove button is clickable.
    expect(screen.getByText('Gone').closest('button')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove "Gone" from the list' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove "Alpha" from the list' }),
    ).toBeInTheDocument();
  });

  it('renders every recovery entry with its own restore and discard actions', () => {
    const backend = new MockBackend();
    useProjectLifecycleStore.setState({
      recoveries: [
        {
          id: 'only',
          title: 'Only',
          filePath: '/songs/Only.lwh',
          savedAt: '2026-12-10T12:00:00Z',
        },
      ],
    });
    const view = renderWelcome(backend);
    expect(screen.getByText(/Restore unsaved changes from “Only”\?/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Restore/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Discard/ })).toHaveLength(1);
    expect(screen.queryByText(/older entr/)).not.toBeInTheDocument();
    view.unmount();

    useProjectLifecycleStore.setState({
      recoveries: [
        {
          id: 'newest',
          title: 'Newest Song',
          filePath: '/songs/Newest Song.lwh',
          savedAt: '2026-12-10T12:00:00Z',
        },
        {
          id: 'older',
          title: 'Older Song',
          filePath: '/songs/Older Song.lwh',
          savedAt: '2026-12-09T12:00:00Z',
        },
      ],
    });
    renderWelcome(backend);

    const prompts = screen.getAllByText(/Restore unsaved changes from “/);
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toHaveTextContent('Restore unsaved changes from “Newest Song”?');
    expect(prompts[1]).toHaveTextContent('Restore unsaved changes from “Older Song”?');
    expect(screen.getByText(/Dec 10, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/Dec 9, 2026/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Restore/ })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /Discard/ })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Restore.*Newest Song/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restore.*Older Song/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Discard.*Newest Song/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Discard.*Older Song/ })).toBeInTheDocument();
    expect(screen.queryByText(/\+\d+ older entr/)).not.toBeInTheDocument();
  });

  it('discarding the older entry removes only it and keeps the newest', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const { newest, older } = await seedTwoRecoveries(backend);

    renderWelcome(backend);

    await user.click(nthButton(screen.getAllByRole('button', { name: /Discard/ }), 1));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recoveries.map((r) => r.id)).toEqual([newest.id]);
    });
    expect((await backend.listRecoveries()).map((r) => r.id)).toEqual([newest.id]);
    expect(screen.getByText(/Restore unsaved changes from “Newest Song”\?/)).toBeInTheDocument();
    expect(screen.queryByText(/from “Older Song”/)).not.toBeInTheDocument();
    expect(older.id).not.toBe(newest.id);
  });

  it('moves focus to the previous entry Restore button after discarding the older entry', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    await seedTwoRecoveries(backend);

    renderWelcome(backend);

    await user.click(nthButton(screen.getAllByRole('button', { name: /Discard/ }), 1));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Restore.*Newest Song/ })).toHaveFocus();
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /Restore.*Newest Song/ }),
    );
  });

  it('moves focus to the next entry Restore button after discarding the newest entry', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    await seedTwoRecoveries(backend);

    renderWelcome(backend);

    await user.click(nthButton(screen.getAllByRole('button', { name: /Discard/ }), 0));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Restore.*Older Song/ })).toHaveFocus();
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /Restore.*Older Song/ }),
    );
    expect(screen.getByText(/Restore unsaved changes from “Older Song”\?/)).toBeInTheDocument();
  });

  it('discarding the last entry returns to the no-recovery state and focuses the welcome heading', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const project = recoveryProject('only-recovery', 'Only Song');
    backend.seedMockRecovery(project, '/songs/Only Song.lwh');
    useProjectLifecycleStore.setState({
      recoveries: [
        {
          id: project.id,
          title: project.meta.title,
          filePath: '/songs/Only Song.lwh',
          savedAt: '2026-12-10T12:00:00Z',
        },
      ],
    });

    renderWelcome(backend);

    const heading = screen.getByRole('heading', { name: 'Start with a Beat' });
    await user.click(screen.getByRole('button', { name: /Discard/ }));
    await waitFor(() => {
      expect(useProjectLifecycleStore.getState().recoveries).toHaveLength(0);
    });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(heading);
    expect(screen.queryByText(/Restore unsaved changes from “/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore/ })).not.toBeInTheDocument();
    expect(await backend.listRecoveries()).toHaveLength(0);
  });

  it('shows the three welcome hints and hides them on dismiss or when tips are off (S14e2)', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    const view = renderWelcome(backend);
    expect(screen.getByText('Good to Know')).toBeInTheDocument();
    expect(screen.getByText(/detects tempo and structure itself/)).toBeInTheDocument();
    expect(screen.getByText(/1 line = 1 bar/)).toBeInTheDocument();
    expect(screen.getByText(/Space plays/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide Hints' }));
    await waitFor(() => {
      expect(useSettingsStore.getState().settings.dismissedTips).toContain('welcome-hints');
    });
    expect(screen.queryByText('Good to Know')).not.toBeInTheDocument();
    view.unmount();

    useSettingsStore.setState({
      settings: { ...DEFAULT_SETTINGS, tipsEnabled: false, dismissedTips: [] },
    });
    renderWelcome(backend);
    expect(screen.queryByText('Good to Know')).not.toBeInTheDocument();
    expect(screen.getByText('Start with a Beat')).toBeInTheDocument();
  });

  it('shows the demo button as a secondary button that opens the demo project', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    renderWelcome(backend);

    const demoButton = screen.getByRole('button', { name: 'View Demo Project' });
    expect(demoButton).toBeInTheDocument();
    // Secondary affordance (border + raised background), not ghost-only text.
    expect(demoButton.className).toContain('border-line-strong');
    expect(demoButton.className).toContain('bg-raised');

    await user.click(demoButton);
    await waitFor(() => {
      expect(useProjectStore.getState().project).not.toBeNull();
    });
  });

  it('reserves the scrollbar gutter on the main scroll container', () => {
    renderWelcome(new MockBackend());

    const scroller = screen.getByTestId('welcome-scroll');
    expect(scroller).toHaveClass('overflow-auto');
    expect(scroller).toHaveClass('lwh-scroll-gutter');
  });
});
