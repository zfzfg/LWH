import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/Toaster';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import type { WordPhonetics } from '@/lib/backend/types';
import { useSettingsStore } from '@/store/settingsStore';
import { WordPopover, wordPopoverPlacement } from './WordPopover';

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
  render(<Toaster />);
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

    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();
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
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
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

  it('shows the not-found text instead of loading forever when the lookup resolves null', async () => {
    const backend = new MockBackend();
    vi.spyOn(backend, 'phoneticsWord').mockResolvedValue(null);
    renderPopover(backend);

    expect(await screen.findByText(/No pronunciation is available for/)).toBeInTheDocument();
    expect(screen.queryByText('Looking up pronunciation…')).not.toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded/)).not.toBeInTheDocument();
    expect(adjustButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('opens the dialog with empty drafts in the not-found state and rejects an empty save without calling the backend', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    vi.spyOn(backend, 'phoneticsWord').mockResolvedValue(null);
    const setEntry = vi.spyOn(backend, 'userLexiconSet');
    renderPopover(backend);

    expect(await screen.findByText(/No pronunciation is available for/)).toBeInTheDocument();
    await user.click(adjustButton());

    expect(
      await screen.findByRole('heading', { name: /Adjust Pronunciation of/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Pronunciation (IPA)' })).toHaveValue('');
    expect(screen.getByRole('spinbutton', { name: 'Syllable Count' })).toHaveValue(null);

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText(/Enter a pronunciation in IPA or a syllable count/),
    ).toBeInTheDocument();
    expect(setEntry).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: /Adjust Pronunciation of/ })).toBeInTheDocument();
  });

  it('saves a syllable count in the not-found state and then shows the saved entry', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend();
    vi.spyOn(backend, 'phoneticsWord').mockResolvedValueOnce(null).mockResolvedValueOnce(REGEN);
    const setEntry = vi.spyOn(backend, 'userLexiconSet');
    renderPopover(backend);

    expect(await screen.findByText(/No pronunciation is available for/)).toBeInTheDocument();
    await user.click(adjustButton());
    expect(
      await screen.findByRole('heading', { name: /Adjust Pronunciation of/ }),
    ).toBeInTheDocument();
    await user.type(screen.getByRole('spinbutton', { name: 'Syllable Count' }), '2');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(setEntry).toHaveBeenCalledWith(
      'de',
      expect.objectContaining({ word: 'Regen', syllables: 2 }),
    );
    expect(await screen.findByText('/ˈreː.ɡən/')).toBeInTheDocument();
    expect(screen.queryByText(/No pronunciation is available for/)).not.toBeInTheDocument();
  });
});

describe('wordPopoverPlacement', () => {
  const viewport = { width: 1024, height: 768 };

  it('keeps start/bottom for a middle anchor', () => {
    expect(wordPopoverPlacement({ x: 100, y: 100 }, viewport)).toEqual({
      side: 'bottom',
      align: 'start',
    });
  });

  it('flips to end just past the right-edge threshold', () => {
    // Threshold x is 1024 - 288 - 8 = 728; one pixel past it flips.
    expect(wordPopoverPlacement({ x: 729, y: 100 }, viewport)).toEqual({
      side: 'bottom',
      align: 'end',
    });
  });

  it('keeps start at the exact right-edge threshold (x + 296 === width)', () => {
    expect(wordPopoverPlacement({ x: 728, y: 100 }, viewport)).toEqual({
      side: 'bottom',
      align: 'start',
    });
  });

  it('flips to top near the bottom edge', () => {
    expect(wordPopoverPlacement({ x: 100, y: 600 }, viewport)).toEqual({
      side: 'top',
      align: 'start',
    });
  });

  it('keeps bottom at the exact bottom threshold (y + 280 === height - 8)', () => {
    expect(wordPopoverPlacement({ x: 100, y: 480 }, viewport)).toEqual({
      side: 'bottom',
      align: 'start',
    });
  });

  it('still flips in a tiny viewport narrower than the popover', () => {
    expect(wordPopoverPlacement({ x: 10, y: 10 }, { width: 100, height: 100 })).toEqual({
      side: 'top',
      align: 'end',
    });
  });

  it('falls back to start/bottom for a NaN anchor', () => {
    expect(wordPopoverPlacement({ x: Number.NaN, y: Number.NaN }, viewport)).toEqual({
      side: 'bottom',
      align: 'start',
    });
  });

  it('falls back to start/bottom for a NaN viewport', () => {
    expect(
      wordPopoverPlacement({ x: 900, y: 700 }, { width: Number.NaN, height: Number.NaN }),
    ).toEqual({ side: 'bottom', align: 'start' });
  });
});
