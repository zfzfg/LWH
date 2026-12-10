import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followUiLanguageSetting } from '@/app/language';
import { i18n } from '@/i18n';
import { BackendContext, MockBackend } from '@/lib/backend';
import { bindSettings } from '@/store/settingsStore';
import { SettingsApp } from './SettingsApp';

async function renderSettings(backend = new MockBackend({ window: 'settings' })) {
  await bindSettings(backend, await backend.getSettings());
  render(
    <BackendContext value={backend}>
      <SettingsApp />
    </BackendContext>,
  );
  return backend;
}

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('settings window', () => {
  it('names the window after the active pane and restores the last pane', async () => {
    await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    expect(screen.getByRole('tab', { name: 'Editor' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(document.title).toBe('Editor');
    });
  });

  it('switches panes and persists the choice', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings();
    await user.click(screen.getByRole('tab', { name: 'AI' }));
    expect(screen.getByRole('switch', { name: 'Turn On AI Assistant' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add Provider/ })).toBeInTheDocument();
    expect((await backend.getSettings()).settingsPane).toBe('ai');
  });

  it('changes the UI language at runtime', async () => {
    const stop = followUiLanguageSetting();
    const user = userEvent.setup();
    const backend = await renderSettings();
    await user.click(screen.getByRole('combobox', { name: 'Language' }));
    await user.click(await screen.findByRole('option', { name: 'Deutsch' }));
    expect((await backend.getSettings()).uiLanguage).toBe('de');
    expect(await screen.findByRole('tab', { name: 'Allgemein' })).toBeInTheDocument();
    stop();
  });

  it('opens the log folder and shows the storage mode', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ window: 'settings', info: { portable: true } }),
    );
    expect(await screen.findByText(/Portable mode/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open Log Folder' }));
    expect(backend.calls).toContain('openFolder:logs');
  });

  it('toggles counting ad-libs in the Editor pane (S10)', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    const toggle = screen.getByRole('switch', { name: 'Count Ad-Libs' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(toggle).toHaveAccessibleDescription(/parentheses/);
    await user.click(toggle);
    await waitFor(async () => {
      expect((await backend.getSettings()).countAdlibs).toBe(false);
    });
  });

  it('closes with Escape', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings();
    await user.keyboard('{Escape}');
    expect(backend.calls).toContain('closeWindow');
  });

  it('configures audio output device and relative volume in the Audio pane', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({
        window: 'settings',
        settings: { settingsPane: 'audio', audioVolume: 80 },
      }),
    );

    expect(await screen.findByText('80 %')).toBeInTheDocument();
    const deviceSelect = await screen.findByRole('combobox', { name: 'Output Device' });
    await user.click(deviceSelect);
    await user.click(await screen.findByRole('option', { name: 'Headphones (Demo)' }));
    await waitFor(async () => {
      expect((await backend.getSettings()).audioOutputDevice).toBe('mock-headphones');
    });

    const volSlider = screen.getByRole('slider', { name: 'Volume' });
    volSlider.focus();
    await user.keyboard('{ArrowLeft}');
    await waitFor(async () => {
      expect((await backend.getSettings()).audioVolume).toBe(79);
    });
  });

  it('saves an AI api key without ever showing it back (S12)', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({
        window: 'settings',
        settings: {
          settingsPane: 'ai',
          aiEnabled: true,
          aiProviders: [
            {
              id: 'p1',
              kind: 'openai',
              name: 'OpenAI',
              baseUrl: 'https://api.openai.com/v1',
              model: 'gpt-test',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );

    const keyInput = await screen.findByLabelText('API Key');
    await user.type(keyInput, 'sk-test-secret');
    await user.click(screen.getByRole('button', { name: 'Save Key' }));
    await waitFor(async () => {
      expect(await backend.aiProviderStatuses()).toEqual([{ id: 'p1', hasKey: true }]);
    });
    expect(screen.getAllByText('Key saved').length).toBeGreaterThan(0);
    // The password field is cleared and the key is never rendered as text.
    expect(keyInput).toHaveValue('');
    expect(document.body.textContent).not.toContain('sk-test-secret');
  });

  it('removing a provider also deletes its stored key (S13b)', async () => {
    // Regression: the keyring entry outlived the provider (orphaned secret).
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({
        window: 'settings',
        settings: {
          settingsPane: 'ai',
          aiEnabled: true,
          aiProviders: [
            {
              id: 'p1',
              kind: 'openai',
              name: 'OpenAI',
              baseUrl: 'https://api.openai.com/v1',
              model: 'gpt-test',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
        aiKeys: { p1: 'sk-old' },
      }),
    );
    const setKey = vi.spyOn(backend, 'aiSetKey');
    await user.click(await screen.findByRole('button', { name: 'Remove Provider' }));
    await waitFor(async () => {
      expect((await backend.getSettings()).aiProviders).toEqual([]);
    });
    expect(setKey).toHaveBeenCalledWith('p1', null);
  });
});
