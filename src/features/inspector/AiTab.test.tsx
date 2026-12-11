import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS, type AiProviderConfig } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { LyricsEditor } from '@/features/editor/LyricsEditor';
import { editorFor } from '@/features/editor/cm/editor-registry';
import { useAiStore } from '@/store/aiStore';
import { useProjectStore } from '@/store/projectStore';
import { useRhymeStore } from '@/store/rhymeStore';
import { bindSettings, useSettingsStore } from '@/store/settingsStore';
import { AiTab } from './AiTab';

const PROVIDER: AiProviderConfig = {
  id: 'p1',
  kind: 'openaiCompatible',
  name: 'Lokal',
  baseUrl: 'http://localhost:11434/v1',
  model: 'demo-model',
  temperature: 0.7,
};

function Harness({ showEditor = true }: { showEditor?: boolean }): ReactNode {
  const project = useProjectStore((s) => s.project);
  return (
    <>
      {showEditor && project ? <LyricsEditor project={project} /> : null}
      <AiTab />
    </>
  );
}

async function renderTab(backend: MockBackend, showEditor = true) {
  await bindSettings(backend, await backend.getSettings());
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <Harness showEditor={showEditor} />
      </TooltipProvider>
    </BackendContext>,
  );
}

beforeEach(() => {
  useAiStore.getState().reset();
  useProjectStore.getState().open(createDemoProject());
  useRhymeStore.setState({ cursorWord: null, pinnedWord: null, lexiconNonce: 0 });
});

afterEach(() => {
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useAiStore.getState().reset();
  useProjectStore.getState().close();
  useRhymeStore.setState({ cursorWord: null, pinnedWord: null });
});

describe('AiTab (S12)', () => {
  it('shows the setup state while AI is off', async () => {
    await renderTab(new MockBackend());
    expect(screen.getByRole('button', { name: /Set Up AI|KI einrichten/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next Line' })).not.toBeInTheDocument();
  });

  it('explains why line actions are disabled without a cursor (S14e)', async () => {
    await renderTab(
      new MockBackend({
        settings: { aiEnabled: true, aiProviders: [PROVIDER], aiDefaultProviderId: 'p1' },
        aiKeys: { p1: 'demo-key' },
      }),
    );
    const complete = screen.getByRole('button', { name: 'Complete Line' });
    expect(complete).toBeDisabled();
    expect(complete).toHaveAttribute('title', 'Place the cursor in a line.');
    expect(screen.getByRole('button', { name: 'Rhymes in Context' })).toHaveAttribute(
      'title',
      expect.stringMatching(/cursor/i),
    );
    expect(screen.getByRole('button', { name: 'Next Line' })).not.toHaveAttribute('title');
  });

  it('generates next-line suggestions with badges via the explicit button', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({
      settings: {
        aiEnabled: true,
        aiProviders: [PROVIDER],
        aiDefaultProviderId: 'p1',
      },
      aiKeys: { p1: 'demo-key' },
    });
    await renderTab(backend);
    await user.click(screen.getByRole('button', { name: 'Next Line' }));
    const insertButtons = await screen.findAllByRole('button', { name: /Insert:/ });
    expect(insertButtons.length).toBeGreaterThan(0);
    expect(screen.getAllByText(/AI Suggestion|KI-Vorschlag/).length).toBeGreaterThan(0);
    // Transparency: provider and host are named, the key never appears.
    expect(document.body.textContent).toContain('localhost:11434');
    expect(document.body.textContent).not.toContain('demo-key');
  });

  it('runs nextLine when the ⌘J nonce fires', async () => {
    const backend = new MockBackend({
      settings: {
        aiEnabled: true,
        aiProviders: [PROVIDER],
        aiDefaultProviderId: 'p1',
      },
      aiKeys: { p1: 'demo-key' },
    });
    await renderTab(backend);
    act(() => {
      useAiStore.getState().requestNextLine();
    });
    await screen.findAllByRole('button', { name: /Insert:/ });
    await waitFor(() => {
      expect(useAiStore.getState().status).toBe('done');
    });
  });

  it('inserts a chosen next-line suggestion into the editor', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({
      settings: {
        aiEnabled: true,
        aiProviders: [PROVIDER],
        aiDefaultProviderId: 'p1',
      },
      aiKeys: { p1: 'demo-key' },
    });
    await renderTab(backend);
    await user.click(screen.getByRole('button', { name: 'Next Line' }));
    const first = (await screen.findAllByRole('button', { name: /Insert:/ }))[0];
    if (!first) throw new Error('no insert button rendered');
    const suggestion = useAiStore.getState().suggestions[0];
    if (!suggestion) throw new Error('no suggestion in store');
    // S16 a11y: the button label carries the syllable verdict for screen
    // readers (its aria-label replaces the visible badge text).
    if (suggestion.targetSyllables !== null) {
      expect(first.getAttribute('aria-label')).toContain('Syllable target');
    }
    await user.click(first);
    expect(screen.getByText(/Suggestion inserted|Vorschlag eingefügt/)).toBeInTheDocument();
    expect(document.body.textContent).toContain(suggestion.text);
  });

  it('tells the user instead of silently doing nothing when no editor is mounted yet', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({
      settings: {
        aiEnabled: true,
        aiProviders: [PROVIDER],
        aiDefaultProviderId: 'p1',
      },
      aiKeys: { p1: 'demo-key' },
    });
    // No LyricsEditor: the lazy editor chunk has not mounted, so no view is
    // registered (the round-1 e2e flake). Suggestions still arrive.
    await renderTab(backend, false);
    const firstSectionId = useProjectStore.getState().project?.sections[0]?.id;
    if (!firstSectionId) throw new Error('demo project has no first section');
    expect(editorFor(firstSectionId)).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Next Line' }));
    const first = (await screen.findAllByRole('button', { name: /Insert:/ }))[0];
    if (!first) throw new Error('no insert button rendered');
    await user.click(first);
    expect(screen.getByText(/editor is not ready yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/Suggestion inserted|Vorschlag eingefügt/)).not.toBeInTheDocument();
  });

  it('cancels on a free Esc but not on one a popover or editor claimed (S13b)', async () => {
    const backend = new MockBackend({
      settings: { aiEnabled: true, aiProviders: [PROVIDER], aiDefaultProviderId: 'p1' },
      aiKeys: { p1: 'demo-key' },
    });
    await renderTab(backend);
    const cancel = vi.spyOn(useAiStore.getState(), 'cancel').mockResolvedValue();
    act(() => {
      useAiStore.setState({ status: 'running', requestId: 'r1' });
    });
    // Regression: closing a popover with Esc also cancelled the AI request.
    const claimed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    claimed.preventDefault();
    act(() => {
      window.dispatchEvent(claimed);
    });
    expect(cancel).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('runs a ⌘J request that arrived before the tab mounted (S13b)', async () => {
    // Regression: ⌘J with the inspector closed only opened the tab – the
    // tab snapshotted the nonce on mount and never generated.
    const backend = new MockBackend({
      settings: { aiEnabled: true, aiProviders: [PROVIDER], aiDefaultProviderId: 'p1' },
      aiKeys: { p1: 'demo-key' },
    });
    useAiStore.getState().requestNextLine();
    await renderTab(backend);
    await screen.findAllByRole('button', { name: /Insert:/ });
    expect(useAiStore.getState().nextLineRequestAt).toBeNull();
  });

  it('reserves the scrollbar gutter on the suggestions scroll viewport', async () => {
    await renderTab(
      new MockBackend({
        settings: { aiEnabled: true, aiProviders: [PROVIDER], aiDefaultProviderId: 'p1' },
        aiKeys: { p1: 'demo-key' },
      }),
    );
    // The suggestions list scrolls in the ScrollArea viewport inside the
    // tab; the Inspector TabsContent around it stays put at normal heights.
    // Scope the search to the AiTab subtree (the harness editor may mount
    // scroll areas of its own).
    let scope: HTMLElement | null = screen.getByRole('button', { name: 'Next Line' });
    while (scope && !scope.querySelector('[data-radix-scroll-area-viewport]')) {
      scope = scope.parentElement;
    }
    const viewport = scope?.querySelector('[data-radix-scroll-area-viewport]');
    expect(viewport).toBeInTheDocument();
    expect(viewport).toHaveClass('lwh-scroll-gutter');
  });

  it('ignores a stale ⌘J request', () => {
    useAiStore.setState({ nextLineRequestAt: 1000 });
    expect(useAiStore.getState().consumeNextLineRequest(1000 + 60_000)).toBe(false);
    expect(useAiStore.getState().nextLineRequestAt).toBeNull();
  });
});
