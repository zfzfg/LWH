import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { usePlatformStore } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import { resetAudioState } from '@/store/audioStore';
import { useProjectLifecycleStore } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings } from '@/store/settingsStore';
import { App } from './App';

async function renderWith(backend: MockBackend) {
  await bindSettings(backend, await backend.getSettings());
  return render(
    <BackendContext value={backend}>
      <App />
    </BackendContext>,
  );
}

function menuItem(items: MenuItemSpec[], id: string): MenuItemSpec | undefined {
  for (const item of items) {
    if (item.type === 'item' && item.id === id) return item;
    if (item.type === 'submenu') {
      const found = menuItem(item.items, id);
      if (found) return found;
    }
  }
  return undefined;
}

beforeEach(() => {
  usePlatformStore.getState().setPlatform('windows');
  // Regular desktop window width.
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
});

afterEach(() => {
  resetAudioState();
  useProjectStore.getState().close();
  useProjectLifecycleStore.setState({ recents: [], recoveries: [], prompt: null });
});

describe('main window', () => {
  it('shows the welcome screen with enabled import and open project actions', async () => {
    await renderWith(new MockBackend());
    expect(screen.getByRole('heading', { name: 'Start with a Beat' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import Beat…' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Open Project…' })).toBeEnabled();
    expect(screen.getByText(/No projects yet/)).toBeInTheDocument();
  });

  it('installs a native menu with enabled and disabled entries', async () => {
    const backend = new MockBackend();
    await renderWith(backend);
    await waitFor(() => {
      expect(menuItem(backend.menu, 'app.settings')).toMatchObject({ enabled: true });
    });
    expect(menuItem(backend.menu, 'file.save')).toMatchObject({ enabled: false });
    expect(menuItem(backend.menu, 'help.shortcuts')).toMatchObject({
      text: 'Keyboard Shortcuts\tCtrl+/',
    });
  });

  it('opens the settings window from the menu', async () => {
    const backend = new MockBackend();
    await renderWith(backend);
    await waitFor(() => {
      expect(backend.menuAction).not.toBeNull();
    });
    act(() => {
      backend.menuAction?.('app.settings');
    });
    expect(backend.calls).toContain('openSettingsWindow');
  });

  it('opens the shortcut overview with Ctrl+/', async () => {
    const user = userEvent.setup();
    await renderWith(new MockBackend());
    await user.keyboard('{Control>}/{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard Shortcuts' });
    expect(within(dialog).getByText('Import Beat…')).toBeInTheDocument();
    expect(within(dialog).getAllByText('coming later').length).toBeGreaterThanOrEqual(3);
  });

  it('shows the workspace for the demo project and toggles panels by shortcut', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    useProjectStore.getState().open(createDemoProject());
    await renderWith(backend);

    expect(screen.getByRole('heading', { name: 'Nachtlicht', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Structure' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument();
    expect(document.title).toBe('Nachtlicht – LWH');

    await user.keyboard('{Control>}b{/Control}');
    expect(screen.queryByRole('navigation', { name: 'Structure' })).not.toBeInTheDocument();
    expect((await backend.getSettings()).panelLayout.sidebarVisible).toBe(false);
    await waitFor(() => {
      expect(menuItem(backend.menu, 'view.toggleSidebar')).toMatchObject({
        text: 'Show Sidebar\tCtrl+B',
      });
    });
  });

  it('collapses the sidebar into an overlay in compact windows', async () => {
    const user = userEvent.setup();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
    useProjectStore.getState().open(createDemoProject());
    await renderWith(new MockBackend());

    expect(screen.queryByRole('navigation', { name: 'Structure' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show Sidebar' }));
    expect(screen.getByRole('navigation', { name: 'Structure' })).toBeInTheDocument();
  });

  it('switches the language at runtime', async () => {
    const { i18n } = await import('@/i18n');
    const backend = new MockBackend();
    await renderWith(backend);
    await act(async () => {
      await i18n.changeLanguage('de');
    });
    expect(screen.getByRole('heading', { name: 'Starte mit einem Beat' })).toBeInTheDocument();
    await waitFor(() => {
      expect(menuItem(backend.menu, 'app.settings')).toMatchObject({
        text: 'Einstellungen…\tStrg+,',
      });
    });
    await act(async () => {
      await i18n.changeLanguage('en');
    });
  });
});
