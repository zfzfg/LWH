import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { LyricsEditor } from '@/features/editor/LyricsEditor';
import { editorFor } from '@/features/editor/cm/editor-registry';
import { insertAiSuggestion, wordRangeAt } from './insert';
import { useProjectStore } from '@/store/projectStore';

function firstLyricSection() {
  const section = createDemoProject().sections.find((s) => s.lyrics.trim() !== '');
  if (!section) throw new Error('demo project has no lyric section');
  return section;
}

function renderEditor() {
  const backend = new MockBackend();
  render(
    <BackendContext value={backend}>
      <TooltipProvider>
        <LyricsEditor project={createDemoProject()} />
      </TooltipProvider>
    </BackendContext>,
  );
  return backend;
}

beforeEach(() => {
  useProjectStore.getState().open(createDemoProject());
});
afterEach(() => {
  useProjectStore.getState().close();
});

describe('insertAiSuggestion (S12)', () => {
  it('inserts the next line after the cursor line', async () => {
    renderEditor();
    const section = firstLyricSection();
    const view = await waitFor(() => {
      const found = editorFor(section.id);
      if (!found) throw new Error('editor not mounted');
      return found;
    });
    const firstLine = section.lyrics.split('\n')[0] ?? '';
    view.dispatch({ selection: { anchor: 3 } });
    expect(insertAiSuggestion(view, 'nextLine', 'Neue Zeile hier')).toBe(true);
    expect(view.state.doc.toString()).toContain(`${firstLine}\nNeue Zeile hier`);
  });

  it('completes at the cursor and replaces the line / a word', async () => {
    renderEditor();
    const section = firstLyricSection();
    const view = await waitFor(() => {
      const found = editorFor(section.id);
      if (!found) throw new Error('editor not mounted');
      return found;
    });
    view.dispatch({ selection: { anchor: 0 } });
    expect(insertAiSuggestion(view, 'completeAtCursor', '>> ')).toBe(true);
    expect(view.state.doc.line(1).text.startsWith('>> ')).toBe(true);
    expect(insertAiSuggestion(view, 'replaceLine', 'Ersatzzeile')).toBe(true);
    expect(view.state.doc.line(1).text).toBe('Ersatzzeile');
    expect(wordRangeAt('Die Nacht ist kalt', 6, 0)).toEqual({ from: 4, to: 9 });
    expect(insertAiSuggestion(view, 'replaceWord', 'Tag', { from: 0, to: 2 })).toBe(true);
  });

  it('rejects empty text', async () => {
    renderEditor();
    const section = firstLyricSection();
    const view = await waitFor(() => {
      const found = editorFor(section.id);
      if (!found) throw new Error('editor not mounted');
      return found;
    });
    expect(insertAiSuggestion(view, 'nextLine', '   ')).toBe(false);
  });
});
