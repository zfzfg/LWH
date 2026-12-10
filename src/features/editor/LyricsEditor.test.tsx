import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useAppCommands } from '@/app/useAppCommands';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project } from '@/lib/project/types';
import { executeCommand } from '@/lib/shortcuts/command-bus';
import { resetAudioState, seekAudioPreview, useAudioStore } from '@/store/audioStore';
import { barStartSec } from '@/lib/project/types';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useHistoryStore } from '@/store/historyStore';
import { useProjectStore } from '@/store/projectStore';
import { useSettingsStore } from '@/store/settingsStore';
import { deleteSectionById } from '@/store/structure-actions';
import { editorFor, focusedEditor } from './cm/editor-registry';
import { LyricsEditor } from './LyricsEditor';
import { wordPopHoverAction } from './SectionEditor';
import { useEditorCommands } from './useEditorCommands';

function Harness({ backend }: { backend: MockBackend }): ReactNode {
  useEditorCommands();
  useAppCommands(backend, () => undefined);
  const project = useProjectStore((s) => s.project);
  return project ? <LyricsEditor project={project} /> : null;
}

function renderEditor() {
  const backend = new MockBackend();
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <Harness backend={backend} />
      </TooltipProvider>
    </BackendContext>,
  );
  return backend;
}

const project = (): Project => {
  const p = useProjectStore.getState().project;
  if (!p) throw new Error('no project');
  return p;
};
const sectionId = (index: number) => project().sections[index]?.id ?? '';
const view = (index: number) => {
  const v = editorFor(sectionId(index));
  if (!v) throw new Error(`no editor for section ${String(index)}`);
  return v;
};

beforeEach(() => {
  resetAudioState();
  useProjectStore.getState().open(createDemoProject());
  useEditorUiStore.setState({ find: { open: false, mode: 'find', nonce: 0 }, followLyrics: true });
});

afterEach(() => {
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useProjectStore.getState().close();
  resetAudioState();
});

describe('LyricsEditor (S07)', () => {
  it('shows every section with header, bar numbers, placeholder and free bars', () => {
    renderEditor();
    expect(screen.getAllByRole('article')).toHaveLength(project().sections.length);
    expect(screen.getByRole('heading', { name: /Strophe 1/ })).toBeInTheDocument();
    // Verse 1 starts at bar 5; line 5 is a rest bar.
    const verse = view(1).dom;
    const labels = Array.from(verse.querySelectorAll('.cm-lwh-bar'))
      .map((el) => el.textContent)
      .filter((label) => label !== '000–000'); // gutter width spacer
    expect(labels.slice(0, 5)).toEqual(['5', '6', '7', '8', '9']);
    expect(verse.querySelectorAll('.cm-lwh-bar.is-rest')).toHaveLength(1);
    expect(view(0).dom.textContent).toContain('Write the first line…');
    expect(screen.getByText('9 bars left')).toBeInTheDocument();
  });

  it('writes typing through to the store and shows overflow', () => {
    renderEditor();
    const intro = view(0); // 4 bars
    act(() => {
      intro.dispatch({ changes: { from: 0, insert: 'eins\nzwei\ndrei\nvier\nfünf\nsechs' } });
    });
    expect(project().sections[0]?.lyrics).toBe('eins\nzwei\ndrei\nvier\nfünf\nsechs');
    expect(screen.getByText('+2 bars past the section end')).toBeInTheDocument();
    const overflow = Array.from(intro.dom.querySelectorAll('.cm-lwh-bar.is-overflow')).map(
      (el) => el.textContent,
    );
    expect(overflow).toEqual(['+1', '+2']);
  });

  it('shows syllable counts once the analysis arrives', async () => {
    renderEditor();
    await waitFor(
      () => {
        const first = view(1).dom.querySelector('.cm-line[data-syl]');
        expect(first?.getAttribute('data-syl')).toBe('12');
      },
      { timeout: 2000 },
    );
  });

  it('follows structure edits: deleted text moves to „Unassigned“ and can be moved back', async () => {
    const user = userEvent.setup();
    renderEditor();
    const hook = project().sections[2];
    act(() => {
      deleteSectionById(hook?.id ?? '');
    });
    expect(editorFor(hook?.id ?? '')).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Unassigned' })).toBeInTheDocument();
    expect(screen.getByText(/From “Hook”/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Move to Section' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Intro' }));
    expect(project().sections[0]?.lyrics).toBe(hook?.lyrics);
    expect(view(0).state.doc.toString()).toBe(hook?.lyrics);
    expect(screen.queryByRole('heading', { name: 'Unassigned' })).not.toBeInTheDocument();

    // Undo brings the piece back; the editor follows the store.
    act(() => {
      useHistoryStore.getState().undo();
    });
    expect(view(0).state.doc.toString()).toBe('');
    expect(screen.getByRole('heading', { name: 'Unassigned' })).toBeInTheDocument();
  });

  it('renames a section from its header', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.click(screen.getByRole('button', { name: 'Strophe 1 – Rename Section' }));
    const input = screen.getByRole('textbox', { name: 'Rename Section' });
    await user.clear(input);
    await user.type(input, 'Erste Strophe{Enter}');
    expect(project().sections[1]?.name).toBe('Erste Strophe');
    expect(screen.getByRole('heading', { name: /Erste Strophe/ })).toBeInTheDocument();
  });

  it('moves between sections with ↓ on the last line and ↑ on the first', () => {
    renderEditor();
    const verse = view(1);
    act(() => {
      verse.focus();
      verse.dispatch({ selection: { anchor: verse.state.doc.length } });
    });
    fireEvent.keyDown(verse.contentDOM, { key: 'ArrowDown', code: 'ArrowDown' });
    expect(focusedEditor()?.sectionId).toBe(sectionId(2));
    expect(view(2).state.selection.main.head).toBeLessThanOrEqual(view(2).state.doc.line(1).to);
    fireEvent.keyDown(view(2).contentDOM, { key: 'ArrowUp', code: 'ArrowUp' });
    expect(focusedEditor()?.sectionId).toBe(sectionId(1));
    expect(useProjectStore.getState().selectedSectionId).toBe(sectionId(1));
  });

  it('jumps to the next/previous section via the commands', () => {
    renderEditor();
    act(() => {
      useProjectStore.getState().setSelectedSection(sectionId(3));
      executeCommand('structure.nextSection', 'ui');
    });
    expect(focusedEditor()?.sectionId).toBe(sectionId(4));
    act(() => {
      executeCommand('structure.previousSection', 'ui');
    });
    expect(focusedEditor()?.sectionId).toBe(sectionId(3));
  });

  it('routes Undo to the focused editor history, otherwise to the global history', async () => {
    renderEditor();
    const verse = view(1);
    const original = verse.state.doc.toString();
    act(() => {
      verse.focus();
      verse.dispatch({ changes: { from: 0, insert: 'X' }, userEvent: 'input.type' });
    });
    expect(project().sections[1]?.lyrics.startsWith('X')).toBe(true);
    act(() => {
      executeCommand('edit.undo', 'menu');
    });
    // The editor history commands load lazily (S16) – the undo lands a
    // microtask later, still before the next paint for the user.
    await waitFor(() => {
      expect(verse.state.doc.toString()).toBe(original);
    });
    expect(project().sections[1]?.lyrics).toBe(original);
  });

  it('finds and replaces across sections; replace all is one global undo step', async () => {
    const user = userEvent.setup();
    renderEditor();
    act(() => {
      executeCommand('edit.replace', 'ui');
    });
    const search = await screen.findByRole('textbox', { name: 'Find' });
    await user.type(search, 'nachtlicht');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(view(2).dom.querySelectorAll('.cm-lwh-match')).toHaveLength(2);
    await user.keyboard('{Enter}');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Replace With' }), 'Morgenlicht');
    await user.click(screen.getByRole('button', { name: 'Replace' }));
    expect(project().sections[2]?.lyrics.match(/Morgenlicht/g)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Replace All' }));
    expect(project().sections[2]?.lyrics).not.toMatch(/Nachtlicht/);
    expect(screen.getByText('No matches')).toBeInTheDocument();
    expect(useHistoryStore.getState().undoStack.at(-1)?.undoLabelKey).toBe(
      'history.undoReplaceAll',
    );

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
    expect(view(2).dom.querySelectorAll('.cm-lwh-match')).toHaveLength(0);
  });

  it('marks the line being played and toggles „follow“', () => {
    renderEditor();
    const grid = project().grid;
    if (!grid) throw new Error('demo has a grid');
    const durationSec = project().audio.durationSec;
    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'paused',
        positionSec: 0,
        durationSec,
        loop: { startSec: 0, endSec: 0, enabled: false },
      });
    });
    act(() => {
      seekAudioPreview(barStartSec(grid, 5) + 0.2); // bar 6 = second verse line
    });
    const playing = () =>
      Array.from(document.querySelectorAll('.cm-gutterElement.is-playing')).map(
        (el) => el.textContent,
      );
    expect(playing()).toEqual(['6']);
    act(() => {
      seekAudioPreview(barStartSec(grid, 20) + 0.2); // first hook line (bar 21)
    });
    expect(playing()).toEqual(['21']);
    act(() => {
      seekAudioPreview(0.1); // pre-roll: nothing is played
    });
    expect(playing()).toEqual([]);
    act(() => {
      executeCommand('view.followLyrics', 'menu');
    });
    expect(useEditorUiStore.getState().followLyrics).toBe(false);
  });

  it('changes the lyrics font size within 14–32 px', () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, editorFontSize: 31 } });
    renderEditor();
    const size = () => useSettingsStore.getState().settings.editorFontSize;
    act(() => {
      executeCommand('view.lyricsLarger', 'ui');
    });
    expect(size()).toBe(32);
    // At the limit the command is disabled.
    act(() => {
      executeCommand('view.lyricsLarger', 'ui');
    });
    expect(size()).toBe(32);
    act(() => {
      executeCommand('view.lyricsActualSize', 'ui');
    });
    expect(size()).toBe(17);
    expect(
      screen
        .getAllByRole('article')[0]
        ?.closest('section')
        ?.style.getPropertyValue('--lwh-editor-font-size'),
    ).toBe('17px');
  });

  it('marks timing overrides in the gutter, moves them on edits and nudges via the line menu (S08)', async () => {
    const user = userEvent.setup();
    renderEditor();
    const verse = view(1);
    const grid = project().grid;
    if (!grid) throw new Error('demo has a grid');

    // Open the line timing menu via Shift+F10 on line 0 and nudge later.
    act(() => {
      verse.focus();
      verse.dispatch({ selection: { anchor: 0 } });
    });
    fireEvent.keyDown(verse.contentDOM, { key: 'F10', shiftKey: true });
    await user.click(await screen.findByRole('menuitem', { name: /1\/16 Bar Later/ }));
    expect(project().sections[1]?.timing).toHaveLength(1);
    expect(verse.dom.querySelectorAll('.cm-lwh-bar.is-override')).toHaveLength(1);

    // Inserting a newline above moves the override to line 1.
    const originalSec = project().sections[1]?.timing[0]?.startSec ?? 0;
    act(() => {
      verse.dispatch({ changes: { from: 0, insert: 'Vorspann\n' } });
    });
    expect(project().sections[1]?.timing).toEqual([{ line: 1, startSec: originalSec }]);

    // Section menu clears overrides of the section.
    await user.click(screen.getByRole('button', { name: 'Options for Strophe 1' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Reset Line Starts' }));
    expect(project().sections[1]?.timing).toEqual([]);
  });

  it('announces bar and syllables of the caret line to screen readers (B19, S13b)', async () => {
    // B19: the gutters are aria-hidden; their facts reach screen readers
    // through a polite live region after the caret changes line.
    renderEditor();
    const verse = view(1);
    act(() => {
      verse.focus();
      verse.dispatch({ selection: { anchor: verse.state.doc.line(2).from } });
    });
    const region = verse.dom.parentElement?.parentElement?.querySelector('[role="status"]');
    await waitFor(() => {
      expect(region?.textContent).toMatch(/^Bar \d+/);
    });
    expect(region?.textContent).toMatch(/syllable/);
  });
});

describe('word popover hover rules (S13b)', () => {
  it('keeps the popover on its word and closes it elsewhere after a grace period', () => {
    const pop = { from: 12, via: 'hover' as const };
    expect(wordPopHoverAction(pop, 12, false)).toBe('keep');
    expect(wordPopHoverAction(pop, 40, false)).toBe('scheduleClose');
    expect(wordPopHoverAction(pop, null, false)).toBe('scheduleClose');
    // The pronunciation dialog pins it; F2 popovers ignore the pointer.
    expect(wordPopHoverAction(pop, 40, true)).toBe('none');
    expect(wordPopHoverAction({ from: 12, via: 'keyboard' }, 40, false)).toBe('none');
    expect(wordPopHoverAction(null, 40, false)).toBe('none');
  });
});
