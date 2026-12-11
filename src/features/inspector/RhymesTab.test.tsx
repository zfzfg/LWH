import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { executeCommand } from '@/lib/shortcuts/command-bus';
import { resetAudioState } from '@/store/audioStore';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { useRhymeStore } from '@/store/rhymeStore';
import { useSettingsStore } from '@/store/settingsStore';
import { editorFor } from '@/features/editor/cm/editor-registry';
import { LyricsEditor } from '@/features/editor/LyricsEditor';
import { useEditorCommands } from '@/features/editor/useEditorCommands';
import { RhymesTab, displayCandidate } from './RhymesTab';

function Harness(): ReactNode {
  useEditorCommands();
  const project = useProjectStore((s) => s.project);
  return (
    <>
      {project ? <LyricsEditor project={project} /> : null}
      <RhymesTab />
    </>
  );
}

function renderTabs() {
  const backend = new MockBackend();
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <Harness />
      </TooltipProvider>
    </BackendContext>,
  );
  return backend;
}

/** Drives the tab query the way typing/pinning in the input does. */
function pinWord(word: string) {
  act(() => {
    useRhymeStore.getState().setPinnedWord(word);
  });
}

beforeEach(() => {
  resetAudioState();
  useProjectStore.getState().open(createDemoProject());
  useEditorUiStore.setState({
    find: { open: false, mode: 'find', nonce: 0 },
    followLyrics: true,
    flowTarget: 'normal',
  });
  useRhymeStore.setState({ cursorWord: null, pinnedWord: null, lexiconNonce: 0 });
});

afterEach(() => {
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useProjectStore.getState().close();
  useRhymeStore.setState({ cursorWord: null, pinnedWord: null });
  resetAudioState();
});

describe('RhymesTab (S11)', () => {
  it('shows the "any syllable count" filter value instead of an empty trigger (S14e)', () => {
    renderTabs();
    const filter = screen.getByRole('combobox', { name: /Syllable Count|Silbenzahl/ });
    expect(filter).toHaveTextContent(/Any Syllable Count|Alle Silbenzahlen/);
  });

  it('capitalizes German noun candidates for display', () => {
    expect(
      displayCandidate({
        word: 'regen',
        kind: 'perfect',
        score: 0.9,
        rankScore: 1,
        syllables: 2,
        matchedSyllables: 2,
        frequencyRank: 3,
        capitalized: true,
      }),
    ).toBe('Regen');
  });

  it('follows the cursor word and replaces it on click (undoable)', async () => {
    renderTabs();
    const sections = useProjectStore.getState().project?.sections ?? [];
    const verse = sections[1];
    if (!verse) throw new Error('demo verse missing');
    const view = editorFor(verse.id);
    if (!view) throw new Error('editor missing');
    const line = verse.lyrics.split('\n')[0] ?? '';
    const start = line.indexOf('Regen');
    expect(start).toBeGreaterThanOrEqual(0);
    act(() => {
      useRhymeStore.getState().setCursorWord({
        word: 'Regen',
        line: 0,
        start,
        end: start + 'Regen'.length,
        from: start,
        to: start + 'Regen'.length,
        sectionId: verse.id,
      });
    });

    const user = userEvent.setup();
    // Demo rhyme for „Regen“ is „Segen“ (perfect, 2 syllables).
    const candidate = await screen.findByRole('button', { name: /Segen/ });
    await user.click(candidate);

    await waitFor(() => {
      expect(view.state.doc.toString()).toContain('Segen');
      expect(view.state.doc.toString()).not.toContain('Regen');
    });
  });

  it('mode commands switch the rhyme setting', async () => {
    renderTabs();
    expect(useSettingsStore.getState().settings.rhymeMode).toBe('end');
    act(() => {
      executeCommand('view.rhymeAll', 'ui');
    });
    await waitFor(() => {
      expect(useSettingsStore.getState().settings.rhymeMode).toBe('all');
    });
    act(() => {
      executeCommand('view.rhymeModeCycle', 'ui');
    });
    await waitFor(() => {
      expect(useSettingsStore.getState().settings.rhymeMode).toBe('vowels');
    });
  });

  it('keeps rhymes usable when only the synonyms load fails', async () => {
    const backend = renderTabs();
    vi.spyOn(backend, 'findSynonyms').mockRejectedValue(new Error('synonyms down'));
    pinWord('Regen');

    // Demo rhyme for „Regen“ is „Segen“; synonyms normally show „Niederschlag“.
    expect(await screen.findByRole('button', { name: /Segen/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Niederschlag')).toBeNull();
  });

  it('retries a failed rhyme load from the failure state', async () => {
    const backend = renderTabs();
    const original = backend.rhymesFind.bind(backend);
    let calls = 0;
    vi.spyOn(backend, 'rhymesFind').mockImplementation((language, word, query) => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new Error('rhymes down'))
        : original(language, word, query);
    });
    pinWord('Regen');

    expect(await screen.findByRole('alert')).toBeTruthy();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /Retry|Erneut/ }));

    expect(await screen.findByRole('button', { name: /Segen/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it('shows a distinct filtered-empty state with a filter reset', async () => {
    renderTabs();
    // „Macht“ has demo rhymes but no synonyms, and every demo rhyme carries
    // matchedSyllables 1 – so the Multi-Syllable filter empties the list.
    pinWord('Macht');
    expect(await screen.findByRole('button', { name: /Nacht/ })).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Multi-Syllable|Mehrsilbig/ }));

    expect(await screen.findByText(/current filters|aktuellen Filter/)).toBeTruthy();
    expect(screen.queryByText(/No rhymes found|Keine Reime/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Nacht/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: /Reset the filters|Filter zurücksetzen/ }));
    expect(await screen.findByRole('button', { name: /Nacht/ })).toBeTruthy();
  });
});
