import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createMockStructureAnalysis } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project, Section } from '@/lib/project/types';
import { applyStructureAnalysis, resetAudioState } from './audioStore';
import {
  appendLyrics,
  assignOrphanToSection,
  discardOrphan,
  replaceAllLyrics,
  setProjectFlowTarget,
  setSectionBarsPerLine,
  updateSongInfo,
} from './editor-actions';
import { useEditorUiStore } from './editorUiStore';
import { applyGrid } from './grid-actions';
import { useHistoryStore } from './historyStore';
import { useProjectStore } from './projectStore';
import { deleteSectionById, mergeWithNextSection, splitSection } from './structure-actions';

const project = (): Project => {
  const p = useProjectStore.getState().project;
  if (!p) throw new Error('no project');
  return p;
};
const section = (index: number): Section => {
  const s = project().sections[index];
  if (!s) throw new Error(`no section ${String(index)}`);
  return s;
};
const undo = () => {
  useHistoryStore.getState().undo();
};
const redo = () => {
  useHistoryStore.getState().redo();
};

beforeEach(() => {
  resetAudioState();
  useProjectStore.getState().open(createDemoProject());
});

afterEach(() => {
  resetAudioState();
  useProjectStore.getState().close();
});

describe('typing (setSectionLyrics)', () => {
  it('updates one section without a history entry and keeps other sections identical', () => {
    const others = project().sections.filter((_, i) => i !== 1);
    useProjectStore.getState().setSectionLyrics(section(1).id, 'neu');
    expect(section(1).lyrics).toBe('neu');
    expect(project().sections.filter((_, i) => i !== 1)).toEqual(others);
    expect(project().sections[0]).toBe(others[0]);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });
});

describe('structural undo keeps text typed since (S07 regression)', () => {
  it('undo of a split keeps edits in the kept section and rescues the removed one', () => {
    const verse = section(1);
    const secondId = splitSection(verse.id, verse.startBar + 8);
    expect(secondId).not.toBeNull();
    useProjectStore.getState().setSectionLyrics(verse.id, `${verse.lyrics}\nNachgetragen`);
    useProjectStore.getState().setSectionLyrics(secondId ?? '', 'Text in der neuen Hälfte');
    undo();
    expect(section(1).id).toBe(verse.id);
    expect(section(1).lyrics).toContain('Nachgetragen');
    expect(project().orphanedLyrics.map((o) => o.text)).toContain('Text in der neuen Hälfte');
  });

  it('undo of a merge never drops text written into the merged section', () => {
    const verse = section(1);
    const hook = section(2);
    mergeWithNextSection(verse.id);
    const merged = section(1).lyrics;
    useProjectStore.getState().setSectionLyrics(verse.id, `${merged}\nNeue Zeile`);
    undo();
    // The hook is back; the verse keeps everything typed (duplicate beats loss).
    expect(section(2).id).toBe(hook.id);
    expect(section(1).lyrics).toContain('Neue Zeile');
    expect(section(2).lyrics).toBe(hook.lyrics);
  });

  it('untouched sections are restored exactly (no false positives)', () => {
    const before = JSON.stringify(project().sections);
    deleteSectionById(section(3).id);
    undo();
    expect(JSON.stringify(project().sections)).toBe(before);
    redo();
    undo();
    expect(JSON.stringify(project().sections)).toBe(before);
  });

  it('grid undo keeps text typed after the grid change', () => {
    const backend = new MockBackend();
    const grid = project().grid;
    if (!grid) throw new Error('demo has a grid');
    applyGrid(backend, { ...grid, bpm: 96, tempoSegments: [] }, 'bpm');
    useProjectStore.getState().setSectionLyrics(section(1).id, 'nach der Tempoänderung');
    undo();
    expect(project().grid?.bpm).toBe(92);
    expect(section(1).lyrics).toBe('nach der Tempoänderung');
  });

  it('structure analysis keeps text of replaced sections as orphaned lyrics', () => {
    const grid = project().grid;
    if (!grid) throw new Error('demo has a grid');
    const analysis = createMockStructureAnalysis(grid, project().audio.durationSec);
    // Shift every detected section so no old section keeps its start bar.
    const shifted = {
      ...analysis,
      sections: analysis.sections.map((s, i) =>
        i === 0 ? { ...s, barCount: s.barCount + 1 } : { ...s, startBar: s.startBar + 1 },
      ),
    };
    const last = shifted.sections.at(-1);
    if (last) last.barCount -= 1;
    const texts = project()
      .sections.filter((s, i) => i > 0 && s.lyrics.trim() !== '')
      .map((s) => s.lyrics);
    applyStructureAnalysis(shifted);
    const orphanTexts = project().orphanedLyrics.map((o) => o.text);
    for (const text of texts) expect(orphanTexts).toContain(text);
    undo();
    expect(project().orphanedLyrics).toHaveLength(0);
  });
});

describe('editor actions with global history', () => {
  it('sets lines per bar with undo', () => {
    expect(setSectionBarsPerLine(section(1).id, 2)).toBe(true);
    expect(section(1).barsPerLine).toBe(2);
    expect(useHistoryStore.getState().undoStack.at(-1)?.undoLabelKey).toBe(
      'history.undoBarsPerLine',
    );
    undo();
    expect(section(1).barsPerLine).toBe(1);
    expect(setSectionBarsPerLine(section(1).id, 1)).toBe(false);
  });

  it('moves orphaned lyrics into a section and back with undo', () => {
    const hook = section(2);
    deleteSectionById(hook.id);
    expect(project().orphanedLyrics).toHaveLength(1);
    const target = section(0);
    expect(assignOrphanToSection(0, target.id)).toBe(true);
    expect(section(0).lyrics).toBe(hook.lyrics);
    expect(project().orphanedLyrics).toHaveLength(0);
    // Text-only edits do not count as manual structure edits… but the delete did.
    expect(useProjectStore.getState().sectionsManuallyEdited).toBe(true);
    undo();
    expect(section(0).lyrics).toBe('');
    expect(project().orphanedLyrics).toHaveLength(1);
    expect(discardOrphan(0)).toBe(true);
    expect(project().orphanedLyrics).toHaveLength(0);
    undo();
    expect(project().orphanedLyrics).toHaveLength(1);
  });

  it('appends without creating rest bars', () => {
    expect(appendLyrics('', 'a\nb\n')).toBe('a\nb');
    expect(appendLyrics('x\n\n', 'a')).toBe('x\na');
  });

  it('replace all is one undo step across sections', () => {
    const count = replaceAllLyrics('Nachtlicht', 'Morgenlicht', {
      caseSensitive: false,
      wholeWord: true,
    });
    expect(count).toBe(2);
    expect(section(2).lyrics).toContain('Morgenlicht');
    expect(useProjectStore.getState().sectionsManuallyEdited).toBe(false);
    undo();
    expect(section(2).lyrics).not.toContain('Morgenlicht');
    expect(replaceAllLyrics('gibt es nicht', 'x', { caseSensitive: false, wholeWord: false })).toBe(
      0,
    );
  });

  it('updates song info with normalisation and undo', () => {
    expect(
      updateSongInfo({ title: '  Neuer Titel ', artist: '  ', keywords: ['a', ' ', ' b '] }),
    ).toBe(true);
    expect(project().meta.title).toBe('Neuer Titel');
    expect(project().meta.artist).toBeUndefined();
    expect(project().meta.keywords).toEqual(['a', 'b']);
    expect(updateSongInfo({ title: '' })).toBe(false); // empty title is refused
    expect(updateSongInfo({ songLanguage: 'en' })).toBe(true);
    undo();
    expect(project().meta.songLanguage).toBe('de');
    undo();
    expect(project().meta.title).toBe('Nachtlicht');
    expect(project().meta.artist).toBe('LWH Demo');
  });
});

describe('flow target (S13b)', () => {
  it('marks the project as changed so the per-project target is saved', () => {
    // Regression: changing the flow target never set `dirty`, so closing
    // the project silently dropped the setting stored in `ui.flowTarget`.
    useEditorUiStore.setState({ flowTarget: 'normal' });
    expect(useProjectStore.getState().dirty).toBe(false);
    setProjectFlowTarget('double');
    expect(useEditorUiStore.getState().flowTarget).toBe('double');
    expect(useProjectStore.getState().dirty).toBe(true);
    useProjectStore.getState().setDirty(false);
    setProjectFlowTarget('double');
    expect(useProjectStore.getState().dirty).toBe(false);
  });
});
