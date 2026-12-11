import { act, render, screen, waitFor } from '@testing-library/react';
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

function renderPopover(
  backend: MockBackend,
  anchor: { word: string; x: number; y: number } = { word: 'Regen', x: 10, y: 10 },
) {
  const utils = render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <WordPopover
          anchor={anchor}
          songLanguage="de"
          rhymeGroup={null}
          onClose={() => undefined}
          onReturnFocus={() => undefined}
        />
      </TooltipProvider>
    </BackendContext>,
  );
  render(<Toaster />);
  return utils;
}

const ORIGINAL_INNER_WIDTH = window.innerWidth;
const ORIGINAL_INNER_HEIGHT = window.innerHeight;

/** Stub `window.innerWidth/innerHeight` (jsdom does not resize on its own). */
function stubViewportSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
}

const adjustButton = () => screen.getByRole('button', { name: /Adjust Pronunciation/ });

afterEach(() => {
  stubViewportSize(ORIGINAL_INNER_WIDTH, ORIGINAL_INNER_HEIGHT);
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

  it('flips placement when the window is resized while the popover is open', async () => {
    const backend = new MockBackend();
    vi.spyOn(backend, 'phoneticsWord').mockResolvedValue(REGEN);
    // Anchor at x=600: at a 1024 px wide viewport the popover (288 px + 8 px
    // padding) still fits to the right (align start); at 800 px it does not.
    stubViewportSize(1024, 768);
    renderPopover(backend, { word: 'Regen', x: 600, y: 10 });
    expect(await screen.findByText('/ˈreː.ɡən/')).toBeInTheDocument();

    // Radix renders the placed alignment as `data-align` on the content.
    const content = () => document.querySelector('[data-align]');
    await waitFor(() => {
      expect(content()).toHaveAttribute('data-align', 'start');
    });

    stubViewportSize(800, 768);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    await waitFor(() => {
      expect(content()).toHaveAttribute('data-align', 'end');
    });

    // Growing the window back flips the placement again.
    stubViewportSize(1024, 768);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    await waitFor(() => {
      expect(content()).toHaveAttribute('data-align', 'start');
    });
  });

  it('removes its window resize listeners on unmount', async () => {
    const backend = new MockBackend();
    vi.spyOn(backend, 'phoneticsWord').mockResolvedValue(REGEN);
    const added: EventListener[] = [];
    const removed: EventListener[] = [];
    const originalAdd = window.addEventListener.bind(window);
    const originalRemove = window.removeEventListener.bind(window);
    const addSpy = vi
      .spyOn(window, 'addEventListener')
      .mockImplementation(
        (
          type: string,
          listener: EventListenerOrEventListenerObject | null,
          options?: boolean | AddEventListenerOptions,
        ) => {
          if (type === 'resize' && typeof listener === 'function') {
            added.push(listener);
          }
          if (listener !== null) {
            originalAdd(type, listener, options);
          }
        },
      );
    const removeSpy = vi
      .spyOn(window, 'removeEventListener')
      .mockImplementation(
        (
          type: string,
          listener: EventListenerOrEventListenerObject | null,
          options?: boolean | EventListenerOptions,
        ) => {
          if (type === 'resize' && typeof listener === 'function') {
            removed.push(listener);
          }
          if (listener !== null) {
            originalRemove(type, listener, options);
          }
        },
      );

    try {
      const { unmount } = renderPopover(backend);
      expect(await screen.findByText('/ˈreː.ɡən/')).toBeInTheDocument();
      // Flush pending effects (Radix positioning) so every mount-time resize
      // listener is registered before the snapshot.
      await act(async () => {
        await Promise.resolve();
      });
      const addedDuringMount = [...added];
      expect(addedDuringMount.length).toBeGreaterThan(0);

      unmount();

      for (const listener of addedDuringMount) {
        expect(removed).toContain(listener);
      }
    } finally {
      addSpy.mockRestore();
      removeSpy.mockRestore();
    }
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
