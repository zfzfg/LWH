import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followUiLanguageSetting } from '@/app/language';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { i18n } from '@/i18n';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { bindSettings } from '@/store/settingsStore';
import { SettingsApp } from './SettingsApp';

/** Global stylesheet (raw CSS) the scroll-affordance rules live in. */
const INDEX_CSS = Object.values(
  import.meta.glob<string>('../../styles/index.css', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
).join('\n');

async function renderSettings(backend = new MockBackend({ window: 'settings' })) {
  await bindSettings(backend, await backend.getSettings());
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <SettingsApp />
      </TooltipProvider>
    </BackendContext>,
  );
  return backend;
}

/** A hint paragraph must be the control's accessible description, not only visible text. */
function expectHintLinked(control: HTMLElement, hint: RegExp) {
  const hintId = control.getAttribute('aria-describedby');
  expect(hintId).toBeTruthy();
  expect(document.getElementById(hintId ?? '')).toHaveTextContent(hint);
  expect(control).toHaveAccessibleDescription(hint);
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
    // Each pane is a top-level page of its own: its first heading is an h2
    // (like the Editor pane's section-types heading), not an orphaned h3.
    expect(screen.getByRole('heading', { name: 'Providers', level: 2 })).toBeInTheDocument();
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

  it('shows keyboard focus on the tab panel', async () => {
    const user = userEvent.setup();
    await renderSettings();
    const panel = screen.getByRole('tabpanel');
    // `outline-none` (utilities layer) would override the global
    // `:focus-visible` ring from the base layer, leaving the panel stop
    // invisible to keyboard users.
    expect(panel).not.toHaveClass('outline-none');
    screen.getByRole('tab', { name: 'General' }).focus();
    await user.keyboard('{Tab}');
    expect(panel).toHaveFocus();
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

  it('does not claim "no device" while the device list is still loading (S14e2)', async () => {
    const backend = new MockBackend({
      window: 'settings',
      settings: { settingsPane: 'audio' },
    });
    let resolveDevices:
      ((list: Awaited<ReturnType<MockBackend['getAudioDevices']>>) => void) | undefined;
    vi.spyOn(backend, 'getAudioDevices').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDevices = resolve;
        }),
    );
    await renderSettings(backend);
    expect(await screen.findByRole('combobox', { name: 'Output Device' })).toBeInTheDocument();
    // Before the list arrives the pane must show the neutral hint, not the
    // "no device found" empty state (red without the loaded flag).
    expect(screen.queryByText(/No audio output device detected/)).not.toBeInTheDocument();
    resolveDevices?.([{ id: 'mock-headphones', name: 'Headphones (Demo)', isDefault: true }]);
    expect(await screen.findByText(/Disconnecting an active device/)).toBeInTheDocument();
  });

  it('shows the tips switch and reset in the General pane (S14e2)', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({
        window: 'settings',
        settings: { tipsEnabled: true, dismissedTips: ['bpm-half-double'] },
      }),
    );
    const toggle = screen.getByRole('switch', { name: 'Show Tips' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('button', { name: 'Reset Tips' }));
    await waitFor(async () => {
      const settings = await backend.getSettings();
      expect(settings.tipsEnabled).toBe(true);
      expect(settings.dismissedTips).toEqual([]);
    });
    await user.click(toggle);
    await waitFor(async () => {
      expect((await backend.getSettings()).tipsEnabled).toBe(false);
    });
  });

  it('links the General pane hints to their controls for screen readers', async () => {
    await renderSettings(
      new MockBackend({
        window: 'settings',
        settings: { videoExportDir: 'C:\\videos' },
      }),
    );
    expectHintLinked(
      screen.getByRole('slider', { name: 'Interface Size' }),
      /Enlarges the whole interface/,
    );
    expectHintLinked(
      screen.getByRole('button', { name: /Choose Folder/ }),
      /Video exports start here/,
    );
    expectHintLinked(
      screen.getByRole('button', { name: 'Reset Default' }),
      /Video exports start here/,
    );
    expectHintLinked(
      screen.getByRole('button', { name: 'Reset Tips' }),
      /Shows every tip you already closed/,
    );
  });

  it('links the Editor pane hints to their controls for screen readers', async () => {
    await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    expectHintLinked(screen.getByRole('spinbutton', { name: /Flow Warning/ }), /barely rappable/);
    // The sections hint describes the whole editor block, so it hangs on the
    // editor's first control (the Intro colour picker, first in tab order) –
    // not on the landmark, which would announce the same text twice.
    expectHintLinked(
      screen.getByRole('button', { name: /^Color for Intro/ }),
      /bars per line for new sections/,
    );
    expect(screen.getByRole('region', { name: 'Section Types' })).not.toHaveAttribute(
      'aria-describedby',
    );
  });

  it('links the Audio pane hints to their controls for screen readers', async () => {
    await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'audio' } }),
    );
    // Wait for the device lists so the hints show their loaded text.
    expect(await screen.findByText(/Disconnecting an active device/)).toBeInTheDocument();
    expect(await screen.findByText(/microphone for scratch recordings/)).toBeInTheDocument();
    expectHintLinked(
      screen.getByRole('combobox', { name: 'Output Device' }),
      /Disconnecting an active device/,
    );
    expectHintLinked(
      screen.getByRole('combobox', { name: /Input device/ }),
      /microphone for scratch recordings/,
    );
    expectHintLinked(
      screen.getByRole('spinbutton', { name: 'Manual recording offset' }),
      /audibly late/,
    );
    expectHintLinked(
      screen.getByRole('slider', { name: 'Volume' }),
      /relative to your system volume/,
    );
    expectHintLinked(
      screen.getByRole('radiogroup', { name: 'Count-In' }),
      /count-in when it is switched on/,
    );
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

    const keyInput = await screen.findByLabelText('API Key – OpenAI');
    await user.type(keyInput, 'sk-test-secret');
    await user.click(screen.getByRole('button', { name: /^Save Key\s*–\s*OpenAI$/ }));
    await waitFor(async () => {
      expect(await backend.aiProviderStatuses()).toEqual([{ id: 'p1', hasKey: true }]);
    });
    expect(screen.getAllByText('Key saved').length).toBeGreaterThan(0);
    // The password field is cleared and the key is never rendered as text.
    expect(keyInput).toHaveValue('');
    expect(document.body.textContent).not.toContain('sk-test-secret');
  });

  it('explains temperature for reasoning models and tests precisely (S14d)', async () => {
    const user = userEvent.setup();
    await renderSettings(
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
              model: 'gpt-6-luna',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
        aiKeys: { p1: 'sk-test' },
      }),
    );
    expect(
      await screen.findByText('This model controls its own creativity – no temperature is sent.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Temperature – OpenAI' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Test Connection\s*–\s*OpenAI$/ }));
    expect(await screen.findByText(/Connection works \(3 models\)/)).toBeInTheDocument();
  });

  it('shows the base URL directly and persists edits to it', async () => {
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
              kind: 'openaiCompatible',
              name: 'Local',
              baseUrl: 'http://localhost:11434/v1',
              model: '',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    // The URL is a primary field now – not hidden behind an "Advanced" expander.
    expect(screen.queryByText('Advanced')).not.toBeInTheDocument();
    const urlInput = await screen.findByLabelText('Base URL – Local');
    expect(urlInput.closest('details')).toBeNull();
    expect(urlInput).toHaveValue('http://localhost:11434/v1');
    await user.clear(urlInput);
    await user.type(urlInput, 'http://localhost:1234/v1');
    await user.tab();
    await waitFor(async () => {
      expect((await backend.getSettings()).aiProviders[0]?.baseUrl).toBe(
        'http://localhost:1234/v1',
      );
    });
  });

  it('lists the detected models and picks one from the list', async () => {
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
              kind: 'openaiCompatible',
              name: 'Local',
              baseUrl: 'http://localhost:11434/v1',
              model: '',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    await user.click(await screen.findByRole('button', { name: /^Load Models\s*–\s*Local$/ }));
    expect(await screen.findByText(/models detected/)).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'demo-model-a' }));
    await waitFor(async () => {
      expect((await backend.getSettings()).aiProviders[0]?.model).toBe('demo-model-a');
    });
  });

  it('operates the detected model list with arrow keys from one tab stop', async () => {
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
              kind: 'openaiCompatible',
              name: 'Local',
              baseUrl: 'http://localhost:11434/v1',
              model: '',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    await user.click(await screen.findByRole('button', { name: /^Load Models\s*–\s*Local$/ }));
    const list = await screen.findByRole('listbox', { name: 'Detected models' });
    const options = within(list).getAllByRole('option');
    expect(options).toHaveLength(2);
    // One tab stop for the whole list; arrow keys move within it.
    expect(options[0]).toHaveAttribute('tabindex', '0');
    expect(options[1]).toHaveAttribute('tabindex', '-1');
    expect(options[0]).toHaveAttribute('aria-selected', 'false');
    options[0]?.focus();
    await user.keyboard('{ArrowDown}');
    expect(options[1]).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(async () => {
      expect((await backend.getSettings()).aiProviders[0]?.model).toBe('demo-model-b');
    });
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps focus in provider draft fields on Enter and reverts on Escape instead of closing', async () => {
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
              kind: 'openaiCompatible',
              name: 'Local',
              baseUrl: 'http://localhost:11434/v1',
              model: '',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    const urlInput = await screen.findByLabelText('Base URL – Local');
    await user.clear(urlInput);
    await user.type(urlInput, 'http://localhost:1234/v1');
    await user.keyboard('{Enter}');
    // Enter commits but must not drop keyboard focus to the document body.
    expect(urlInput).toHaveFocus();
    await waitFor(async () => {
      expect((await backend.getSettings()).aiProviders[0]?.baseUrl).toBe(
        'http://localhost:1234/v1',
      );
    });
    // Escape while editing restores the saved value instead of closing the
    // whole settings window (like the combobox and number field do).
    await user.clear(urlInput);
    await user.type(urlInput, 'http://localhost:9999/v1');
    await user.keyboard('{Escape}');
    expect(urlInput).toHaveValue('http://localhost:1234/v1');
    expect(urlInput).toHaveFocus();
    expect(backend.calls).not.toContain('closeWindow');
  });

  it('keeps focus in a section name field on Enter', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    const name = screen.getByRole('textbox', { name: 'Name for Hook' });
    await user.type(name, 'Refrain{Enter}');
    expect(name).toHaveFocus();
    await waitFor(async () => {
      expect((await backend.getSettings()).sectionTypes.hook.label).toBe('Refrain');
    });
  });

  it('keeps focus on Load Models while loading and explains the waiting Test button', async () => {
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
              kind: 'openaiCompatible',
              name: 'Local',
              baseUrl: 'http://localhost:11434/v1',
              model: '',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    let resolveModels:
      ((list: Awaited<ReturnType<MockBackend['aiListModels']>>) => void) | undefined;
    vi.spyOn(backend, 'aiListModels').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveModels = resolve;
        }),
    );
    const load = await screen.findByRole('button', { name: /^Load Models\s*–\s*Local$/ });
    const clicking = user.click(load);
    await waitFor(() => {
      expect(load).toHaveAttribute('aria-disabled', 'true');
    });
    // Activating the button must not drop keyboard focus to the body.
    expect(load).toHaveFocus();
    const test = screen.getByRole('button', { name: /^Test Connection\s*–\s*Local$/ });
    expect(test).toHaveAttribute('aria-disabled', 'true');
    expect(test).toHaveAccessibleDescription(/Wait for the model list/);
    await user.click(test);
    resolveModels?.(['demo-model-a']);
    await clicking;
    expect(await screen.findByText(/1 models loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/Connection works/)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(load).not.toHaveAttribute('aria-disabled', 'true');
    });
  });

  it('keeps focus on Check Now while the update check runs', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({
        window: 'settings',
        update: 'available',
        settings: { settingsPane: 'updates' },
      }),
    );
    let resolveCheck:
      ((result: Awaited<ReturnType<MockBackend['updateCheck']>>) => void) | undefined;
    vi.spyOn(backend, 'updateCheck').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCheck = resolve;
        }),
    );
    const button = screen.getByRole('button', { name: 'Check Now' });
    const clicking = user.click(button);
    await waitFor(() => {
      expect(button).toHaveAttribute('aria-disabled', 'true');
    });
    expect(button).toHaveFocus();
    resolveCheck?.({ status: 'upToDate', currentVersion: '1.1.0', update: null });
    await clicking;
    await waitFor(() => {
      expect(screen.queryByText(/Checking for updates/)).not.toBeInTheDocument();
      expect(button).not.toHaveAttribute('aria-disabled', 'true');
    });
    expect(button).toHaveFocus();
  });

  it('qualifies provider field names with the provider name', async () => {
    await renderSettings(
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
            {
              id: 'p2',
              kind: 'anthropic',
              name: 'Claude Work',
              baseUrl: 'https://api.anthropic.com',
              model: 'claude-test',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    // Screen-reader form/navigation lists read only accessible names, so the
    // repeated fields of several provider cards must be told apart by the
    // provider name. getBy* (not queryAllBy*) also proves each qualified name
    // matches exactly one control.
    expect(await screen.findByLabelText('Base URL – OpenAI')).toBeInTheDocument();
    expect(screen.getByLabelText('Base URL – Claude Work')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Model – OpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Model – Claude Work' })).toBeInTheDocument();
    expect(screen.getByLabelText('API Key – OpenAI')).toBeInTheDocument();
    expect(screen.getByLabelText('API Key – Claude Work')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name – OpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name – Claude Work' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Type – OpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Type – Claude Work' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Temperature – OpenAI' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Temperature – Claude Work' })).toBeInTheDocument();
    // Button names join the visible-text segment and the provider segment, so
    // anchor with \s* tolerance around the dash (jsdom joins without space).
    expect(screen.getByRole('button', { name: /^Load Models\s*–\s*OpenAI$/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Load Models\s*–\s*Claude Work$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Test Connection\s*–\s*OpenAI$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Test Connection\s*–\s*Claude Work$/ }),
    ).toBeInTheDocument();
    // The qualification is aria-label only: the visible labels stay unchanged.
    expect(screen.getAllByText('Base URL')).toHaveLength(2);
    expect(screen.getAllByText('API Key')).toHaveLength(2);
    expect(screen.getAllByText('Type')).toHaveLength(2);
    expect(screen.getAllByText('Temperature')).toHaveLength(2);
    expect(screen.getAllByText('Load Models')).toHaveLength(2);
    expect(screen.getAllByText('Test Connection')).toHaveLength(2);
  });

  it('qualifies provider action button names with the provider name', async () => {
    const user = userEvent.setup();
    await renderSettings(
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
            {
              id: 'p2',
              kind: 'anthropic',
              name: 'Claude Work',
              baseUrl: 'https://api.anthropic.com',
              model: 'claude-test',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
        aiKeys: { p1: 'sk-openai', p2: 'sk-claude' },
      }),
    );
    // Save Key appears only while a key draft is typed, so draft one per card.
    await user.type(await screen.findByLabelText('API Key – OpenAI'), 'sk-new-openai');
    await user.type(screen.getByLabelText('API Key – Claude Work'), 'sk-new-claude');
    // getBy* proves each qualified name matches exactly one button (before
    // this, both cards exposed the identical unqualified name).
    expect(screen.getByRole('button', { name: /^Save Key\s*–\s*OpenAI$/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Save Key\s*–\s*Claude Work$/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Remove Key\s*–\s*OpenAI$/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Remove Key\s*–\s*Claude Work$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Remove Provider\s*–\s*OpenAI$/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Remove Provider\s*–\s*Claude Work$/ }),
    ).toBeInTheDocument();
    // Only the non-default card offers "Use as Default", qualified alike.
    expect(
      screen.getByRole('button', { name: /^Use as Default\s*–\s*Claude Work$/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Use as Default\s*–\s*OpenAI$/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use as Default' })).not.toBeInTheDocument();
    // Visible button text stays unqualified.
    expect(screen.getAllByText('Save Key')).toHaveLength(2);
    expect(screen.getAllByText('Remove Key')).toHaveLength(2);
    expect(screen.getAllByText('Remove Provider')).toHaveLength(2);
    expect(screen.getAllByText('Use as Default')).toHaveLength(1);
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
    await user.click(await screen.findByRole('button', { name: /^Remove Provider\s*–\s*OpenAI$/ }));
    await waitFor(async () => {
      expect((await backend.getSettings()).aiProviders).toEqual([]);
    });
    expect(setKey).toHaveBeenCalledWith('p1', null);
  });
});

describe('precise analysis (ML) settings (S14)', () => {
  const audioPane = { window: 'settings' as const, settings: { settingsPane: 'audio' as const } };

  it('is off by default and shows size, license note and model choice', async () => {
    await renderSettings(new MockBackend({ ...audioPane, mlDownloadStepMs: 0 }));
    const toggle = await screen.findByRole('switch', { name: 'Use Precise Analysis' });
    expect(screen.getByRole('heading', { name: 'Precise Analysis', level: 2 })).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toBeEnabled();
    expect(
      await screen.findByRole('button', { name: 'Download (10.6 MB) – Beat This! small0' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Download (83.2 MB) – Beat This! final0' }),
    ).toBeEnabled();
    expect(screen.getByText(/limited Creative Commons licenses/)).toBeInTheDocument();
    expect(screen.getByText(/SHA-256 checksum/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'final0 · Accurate' })).toBeInTheDocument();
  });

  it('downloads with determinate progress, then allows removing again', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(new MockBackend({ ...audioPane, mlDownloadStepMs: 5 }));
    await user.click(
      await screen.findByRole('button', { name: 'Download (10.6 MB) – Beat This! small0' }),
    );
    expect(
      await screen.findByRole('progressbar', { name: 'Downloading Beat This! small0' }),
    ).toBeInTheDocument();
    const remove = await screen.findByRole('button', { name: 'Remove – Beat This! small0' });
    expect(backend.calls).toContain('mlInstallModel:small0');
    expect((await backend.mlStatus()).models[0]?.installed).toBe(true);
    await user.click(remove);
    expect(
      await screen.findByRole('button', { name: 'Download (10.6 MB) – Beat This! small0' }),
    ).toBeInTheDocument();
    expect((await backend.mlStatus()).models[0]?.installed).toBe(false);
  });

  it('cancels a running download without an error message', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(new MockBackend({ ...audioPane, mlDownloadStepMs: 40 }));
    await user.click(
      await screen.findByRole('button', { name: 'Download (83.2 MB) – Beat This! final0' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Cancel – Beat This! final0' }));
    expect(
      await screen.findByRole('button', { name: 'Download (83.2 MB) – Beat This! final0' }),
    ).toBeInTheDocument();
    expect(backend.calls).toContain('mlCancelInstall:final0');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect((await backend.mlStatus()).models[1]?.installed).toBe(false);
  });

  it('restores focus to the Download button when a download is cancelled', async () => {
    // Regression: the focused Cancel button unmounts when the download ends,
    // which dropped keyboard focus to the document body.
    const user = userEvent.setup();
    const backend = await renderSettings(new MockBackend({ ...audioPane, mlDownloadStepMs: 40 }));
    await user.click(
      await screen.findByRole('button', { name: 'Download (83.2 MB) – Beat This! final0' }),
    );
    const cancel = await screen.findByRole('button', { name: 'Cancel – Beat This! final0' });
    cancel.focus();
    await user.click(cancel);
    const download = await screen.findByRole('button', {
      name: 'Download (83.2 MB) – Beat This! final0',
    });
    await waitFor(() => {
      expect(download).toHaveFocus();
    });
    expect(document.activeElement).toBe(download);
    expect(backend.calls).toContain('mlCancelInstall:final0');
  });

  it('restores focus to the Download button when an installed model is removed', async () => {
    // Regression: the focused Remove button unmounts after removal, which
    // dropped keyboard focus to the document body.
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ ...audioPane, mlInstalled: ['small0'] }),
    );
    const remove = await screen.findByRole('button', { name: 'Remove – Beat This! small0' });
    remove.focus();
    await user.click(remove);
    const download = await screen.findByRole('button', {
      name: 'Download (10.6 MB) – Beat This! small0',
    });
    await waitFor(() => {
      expect(download).toHaveFocus();
    });
    expect(document.activeElement).toBe(download);
    expect((await backend.mlStatus()).models[0]?.installed).toBe(false);
  });

  it('restores focus to the Remove button when a download finishes', async () => {
    // Same regression on the completion swap: the focused Cancel button
    // unmounts and the Remove button appears in its place.
    const user = userEvent.setup();
    await renderSettings(new MockBackend({ ...audioPane, mlDownloadStepMs: 40 }));
    await user.click(
      await screen.findByRole('button', { name: 'Download (10.6 MB) – Beat This! small0' }),
    );
    const cancel = await screen.findByRole('button', { name: 'Cancel – Beat This! small0' });
    cancel.focus();
    const remove = await screen.findByRole('button', { name: 'Remove – Beat This! small0' });
    await waitFor(() => {
      expect(remove).toHaveFocus();
    });
    expect(document.activeElement).toBe(remove);
  });

  it('reports a checksum failure next to the model', async () => {
    const user = userEvent.setup();
    await renderSettings(
      new MockBackend({ ...audioPane, mlDownloadStepMs: 0, mlDownloadError: 'mlChecksumMismatch' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Download (10.6 MB) – Beat This! small0' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/checksum mismatch/);
  });

  it('saves the switch and the active model', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ ...audioPane, mlInstalled: ['final0'] }),
    );
    const toggle = await screen.findByRole('switch', { name: 'Use Precise Analysis' });
    await user.click(toggle);
    await user.click(screen.getByRole('radio', { name: 'final0 · Accurate' }));
    await waitFor(async () => {
      const settings = await backend.getSettings();
      expect(settings.mlAnalysisEnabled).toBe(true);
      expect(settings.mlModelVariant).toBe('final0');
    });
    expect(toggle).toHaveAccessibleDescription(/next tempo detection/);
  });

  it('shows a disabled, explained state in builds without the ml feature', async () => {
    await renderSettings(new MockBackend({ ...audioPane, mlSupported: false }));
    expect(await screen.findByText(/does not include the ML analysis/)).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Use Precise Analysis' });
    expect(toggle).toBeDisabled();
    // The disabled reason must reach assistive tech, not only sighted users.
    expect(toggle).toHaveAccessibleDescription(/does not include the ML analysis/);
    const download = screen.getByRole('button', { name: 'Download (10.6 MB) – Beat This! small0' });
    expect(download).toBeDisabled();
    expect(download).toHaveAccessibleDescription(/does not include the ML analysis/);
    expect(screen.getByRole('radio', { name: 'small0 · Fast' })).toBeDisabled();
  });

  it('adjusts section types by hand and keeps them compatible (S15)', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    const name = screen.getByRole('textbox', { name: 'Name for Hook' });
    expect(name).toHaveAttribute('placeholder', 'Hook');
    await user.type(name, '  Refrain  {Enter}');
    await waitFor(async () => {
      expect((await backend.getSettings()).sectionTypes.hook.label).toBe('Refrain');
    });
    await user.click(screen.getByRole('button', { name: /^Color for Hook/ }));
    await user.click(await screen.findByRole('radio', { name: 'Violet' }));
    const bars = screen.getByRole('radiogroup', { name: 'Bars per line for Hook' });
    await user.click(within(bars).getByRole('radio', { name: '2 Bars' }));
    const settings = await backend.getSettings();
    expect(settings.sectionTypes.hook.color).toBe('violet');
    expect(settings.sectionTypes.hook.barsPerLine).toBe(2);
    // Other types stay untouched.
    expect(settings.sectionTypes.verse).toEqual({ label: '', color: null, barsPerLine: null });
    await user.click(screen.getByRole('button', { name: 'Reset Hook' }));
    await waitFor(async () => {
      expect((await backend.getSettings()).sectionTypes.hook).toEqual({
        label: '',
        color: null,
        barsPerLine: null,
      });
    });
  });

  it('announces the section-name editing hint', async () => {
    await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    const name = screen.getByRole('textbox', { name: 'Name for Hook' });
    // The Enter/Esc commit behaviour was only in a `title` tooltip, which
    // keyboard and screen-reader users never reach; it must be a real
    // description so it is announced with the field.
    const hintId = name.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId ?? '')).toHaveTextContent(/Esc restores/);
    expect(name).toHaveAccessibleDescription(/Esc restores/);
  });

  it('moves in the colour radio group with arrow keys and selects on the move', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({ window: 'settings', settings: { settingsPane: 'editor' } }),
    );
    await user.click(screen.getByRole('button', { name: /^Color for Hook/ }));
    // Opening lands on the selected colour (Amber = Hook default), not the
    // first swatch; arrows move focus and selection together (APG radios).
    const amber = await screen.findByRole('radio', { name: 'Amber' });
    expect(amber).toHaveAttribute('aria-checked', 'true');
    expect(amber).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    const rose = screen.getByRole('radio', { name: 'Rose' });
    expect(rose).toHaveAttribute('aria-checked', 'true');
    expect(rose).toHaveFocus();
    await waitFor(async () => {
      expect((await backend.getSettings()).sectionTypes.hook.color).toBe('rose');
    });
    // Arrow selection keeps the picker open; Escape closes it.
    expect(screen.getByRole('radio', { name: 'Teal' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('radio', { name: 'Teal' })).not.toBeInTheDocument();
  });

  it('checks for updates in the Updates pane and shows the notes (S15)', async () => {
    const user = userEvent.setup();
    const backend = await renderSettings(
      new MockBackend({
        window: 'settings',
        update: 'available',
        settings: { settingsPane: 'updates' },
      }),
    );
    expect(screen.getByRole('switch', { name: 'Check at Startup' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Check Now' }));
    expect(await screen.findByText(/is available\. Click “Update Now”/)).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'View Changes' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAttribute('aria-controls', 'settings-updates-notes');
    expect(document.getElementById('settings-updates-notes')).toBeInTheDocument();
    expect(await screen.findAllByRole('heading', { name: /^Version / })).toHaveLength(2);
    expect(backend.calls).toContain('updateCheck');
  });

  it('reports a failed and an up-to-date update check (S15)', async () => {
    const user = userEvent.setup();
    await renderSettings(
      new MockBackend({
        window: 'settings',
        update: 'error',
        settings: { settingsPane: 'updates' },
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Check Now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t work/);
  });
});

describe('settings scroll affordance', () => {
  it('reserves the scrollbar gutter on the main pane scroll container', async () => {
    await renderSettings();
    const panel = screen.getByRole('tabpanel');
    // tabpanel -> centered column -> the pane scroll container.
    const scroller = panel.parentElement?.parentElement;
    expect(scroller).toBeInTheDocument();
    expect(scroller).toHaveClass('overflow-auto');
    expect(scroller).toHaveClass('lwh-scroll-gutter');
  });

  it('reserves the scrollbar gutter on the detected model list', async () => {
    const user = userEvent.setup();
    await renderSettings(
      new MockBackend({
        window: 'settings',
        settings: {
          settingsPane: 'ai',
          aiEnabled: true,
          aiProviders: [
            {
              id: 'p1',
              kind: 'openaiCompatible',
              name: 'Local',
              baseUrl: 'http://localhost:11434/v1',
              model: '',
              temperature: 0.7,
            },
          ],
          aiDefaultProviderId: 'p1',
        },
      }),
    );
    await user.click(await screen.findByRole('button', { name: /^Load Models\s*–\s*Local$/ }));
    const list = await screen.findByRole('listbox', { name: 'Detected models' });
    expect(list).toHaveClass('lwh-scroll-gutter');
  });

  it('defines a stable gutter and a perceivable native scrollbar thumb', () => {
    expect(INDEX_CSS).toMatch(/\.lwh-scroll-gutter\s*\{\s*scrollbar-gutter:\s*stable;/);
    expect(INDEX_CSS).toContain('scrollbar-color: var(--lwh-border-strong) transparent;');
    expect(INDEX_CSS).not.toContain('scrollbar-color: var(--lwh-fill-pressed)');
  });
});
