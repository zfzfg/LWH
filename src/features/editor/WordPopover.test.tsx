import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import type { WordPhonetics } from '@/lib/backend/types';
import { useSettingsStore } from '@/store/settingsStore';
import { WordPopover } from './WordPopover';

const REGEN: WordPhonetics = {
  word: 'Regen',
  phonemes: [],
  syllables: [],
  syllableCount: 2,
  source: 'rules',
  ipa: 'ˈreː.ɡən',
  hyphenation: ['Re', 'gen'],
  rhymeKey: 'eː.ɡən',
  vowels: ['e', 'e'],
};

function renderPopover(backend: MockBackend) {
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <WordPopover
          anchor={{ word: 'Regen', x: 10, y: 10 }}
          songLanguage="de"
          rhymeGroup={null}
          onClose={() => undefined}
          onReturnFocus={() => undefined}
        />
      </TooltipProvider>
    </BackendContext>,
  );
}

const adjustButton = () => screen.getByRole('button', { name: /Adjust Pronunciation/ });

afterEach(() => {
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
});

describe('WordPopover', () => {
  it('offers Retry after a failed lookup and shows the details after a successful retry', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    vi.spyOn(backend, 'phoneticsWord')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(REGEN);
    renderPopover(backend);

    expect(await screen.findByText(/No pronunciation found/)).toBeInTheDocument();
    // Without details there is nothing to prefill: Adjust must stay unavailable
    // so the dialog cannot open with empty drafts and save an empty entry.
    // (aria-disabled, not the disabled attribute: an F2-opened popover keeps
    // focus on this button while loading – S13b e2e in shell.spec.ts.)
    expect(adjustButton()).toHaveAttribute('aria-disabled', 'true');
    await user.click(adjustButton());
    expect(screen.queryByRole('textbox', { name: 'Pronunciation (IPA)' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try Again' }));

    expect(await screen.findByText('/ˈreː.ɡən/')).toBeInTheDocument();
    expect(screen.getByText('Re·gen')).toBeInTheDocument();
    expect(screen.queryByText(/No pronunciation found/)).not.toBeInTheDocument();
    expect(adjustButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps Adjust disabled while loading, then opens the dialog with prefilled drafts', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    let resolveWord: (value: WordPhonetics) => void = () => undefined;
    vi.spyOn(backend, 'phoneticsWord').mockImplementation(
      () =>
        new Promise<WordPhonetics>((resolve) => {
          resolveWord = resolve;
        }),
    );
    renderPopover(backend);

    expect(screen.getByText('Looking up pronunciation…')).toBeInTheDocument();
    expect(adjustButton()).toHaveAttribute('aria-disabled', 'true');

    act(() => {
      resolveWord(REGEN);
    });
    expect(await screen.findByText('/ˈreː.ɡən/')).toBeInTheDocument();
    expect(adjustButton()).not.toHaveAttribute('aria-disabled', 'true');

    await user.click(adjustButton());
    expect(
      await screen.findByRole('heading', { name: /Adjust Pronunciation of/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Pronunciation (IPA)' })).toHaveValue('ˈreː.ɡən');
    expect(screen.getByRole('spinbutton', { name: 'Syllable Count' })).toHaveValue(2);
  });
});
