import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StructureAnalysis } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createMockStructureAnalysis } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project } from '@/lib/project/types';
import { isValidPartition, totalBarsOf } from '@/lib/structure/section-ops';
import {
  analyzeStructureFlow,
  applyStructureAnalysis,
  importBeatFromPath,
  resetAudioState,
  useAudioStore,
} from './audioStore';
import { useHistoryStore } from './historyStore';
import { useProjectStore } from './projectStore';
import {
  changeSectionKindById,
  deleteSectionById,
  insertAfterSection,
  loopSectionById,
  mergeWithNextSection,
  moveSectionBoundary,
  renameSectionById,
  splitSection,
} from './structure-actions';

function openDemo(): Project {
  const project = createDemoProject();
  useProjectStore.getState().open(project);
  return project;
}

beforeEach(() => {
  resetAudioState();
  openDemo();
});

afterEach(() => {
  resetAudioState();
  useProjectStore.getState().close();
});

describe('structure actions with global history (plan D21/S06)', () => {
  it('split/undo/redo restores the exact partition', () => {
    const before = useProjectStore.getState().project?.sections ?? [];
    const verseId = before[1]?.id ?? '';
    const beforeJson = JSON.stringify(before);
    const secondId = splitSection(verseId, 12);
    expect(secondId).not.toBeNull();
    const afterSplit = useProjectStore.getState().project?.sections ?? [];
    expect(isValidPartition(afterSplit, 72)).toBe(true);
    expect(afterSplit.length).toBe(before.length + 1);
    expect(useHistoryStore.getState().undoStack.length).toBeGreaterThan(0);

    useHistoryStore.getState().undo();
    expect(JSON.stringify(useProjectStore.getState().project?.sections)).toBe(beforeJson);
    // History entries carry complete named menu labels.
    const entry = useHistoryStore.getState().redoStack[0];
    expect(entry?.redoLabelKey).toBe('history.redoSplitSection');
    expect(entry?.undoLabelKey).toBe('history.undoSplitSection');
    useHistoryStore.getState().redo();
    expect(isValidPartition(useProjectStore.getState().project?.sections ?? [], 72)).toBe(true);
  });

  it('delete moves lyrics to orphanedLyrics and undo restores them', () => {
    const sections = useProjectStore.getState().project?.sections ?? [];
    const verse = sections[1];
    if (!verse) throw new Error('demo verse missing');
    expect(deleteSectionById(verse.id)).toBe(true);
    const project = useProjectStore.getState().project;
    expect(isValidPartition(project?.sections ?? [], 72)).toBe(true);
    expect(project?.orphanedLyrics.length).toBe(1);
    expect(project?.orphanedLyrics[0]?.fromSectionName).toBe(verse.name);
    expect(project?.orphanedLyrics[0]?.text).toContain('Neonlicht');

    useHistoryStore.getState().undo();
    const restored = useProjectStore.getState().project;
    expect(restored?.sections.some((s) => s.id === verse.id)).toBe(true);
    expect(restored?.orphanedLyrics.length).toBe(0);
  });

  it('merge, insert, rename, kind change and boundary move stay gapless', () => {
    const sections = useProjectStore.getState().project?.sections ?? [];
    const intro = sections[0];
    const verse = sections[1];
    if (!intro || !verse) throw new Error('demo sections missing');

    expect(mergeWithNextSection(intro.id)).toBe(true);
    expect(isValidPartition(useProjectStore.getState().project?.sections ?? [], 72)).toBe(true);

    const verseNow = useProjectStore.getState().project?.sections[0];
    if (!verseNow) throw new Error('merged section missing');
    const insertedId = insertAfterSection(verseNow.id, 'preChorus');
    expect(insertedId).not.toBeNull();
    expect(isValidPartition(useProjectStore.getState().project?.sections ?? [], 72)).toBe(true);

    expect(renameSectionById(verseNow.id, 'Strophe (eigen)')).toBe(true);
    expect(changeSectionKindById(verseNow.id, 'bridge')).toBe(true);
    const renamed = useProjectStore.getState().project?.sections.find((s) => s.id === verseNow.id);
    // Custom name survives a kind change.
    expect(renamed?.name).toBe('Strophe (eigen)');
    expect(renamed?.kind).toBe('bridge');

    // The insert split the 20 merged bars at 10: moving there is a no-op and
    // must not add a history entry (S06c regression).
    const depth = useHistoryStore.getState().undoStack.length;
    expect(moveSectionBoundary(0, 10)).toBe(false);
    expect(useHistoryStore.getState().undoStack.length).toBe(depth);
    expect(moveSectionBoundary(0, 12)).toBe(true);
    const moved = useProjectStore.getState().project?.sections ?? [];
    expect(isValidPartition(moved, 72)).toBe(true);
    expect(moved[1]?.startBar).toBe(12);
  });

  it('marks the structure manually edited and undo clears it via snapshot', () => {
    const sections = useProjectStore.getState().project?.sections ?? [];
    const verse = sections[1];
    if (!verse) throw new Error('demo verse missing');
    renameSectionById(verse.id, 'Umbenannt');
    expect(useProjectStore.getState().sectionsManuallyEdited).toBe(true);
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().sectionsManuallyEdited).toBe(false);
  });

  it('loopSectionById sets the engine loop to the section range', async () => {
    const backend = new MockBackend();
    backend.seedLoadedAudio(192);
    const sections = useProjectStore.getState().project?.sections ?? [];
    const hook = sections[2];
    if (!hook) throw new Error('demo hook missing');
    await loopSectionById(backend, hook.id);
    const loop = useAudioStore.getState().loop;
    expect(loop.enabled).toBe(true);
    expect(loop.startSec).toBeCloseTo(0.52 + hook.startBar * (4 * (60 / 92)), 5);
    expect(loop.endSec).toBeCloseTo(0.52 + (hook.startBar + hook.barCount) * (4 * (60 / 92)), 5);
    expect(totalBarsOf(sections)).toBe(72);
  });
});

describe('analyzeStructureFlow (S06)', () => {
  it('applies detected sections and vocal/key data', async () => {
    const backend = new MockBackend();
    backend.seedLoadedAudio(192);
    const outcome = await analyzeStructureFlow(backend);
    expect(outcome).toBe('done');
    const project = useProjectStore.getState().project;
    expect(project?.sections.length).toBeGreaterThan(1);
    expect(isValidPartition(project?.sections ?? [])).toBe(true);
    expect(project?.sections[0]?.startBar).toBe(0);
    const result = useAudioStore.getState().structureResult;
    expect(result?.vocalSpace.length).toBeGreaterThan(0);
    expect(result?.vocalSpace.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(result?.key?.mode).toBe('minor');
    // Undoable.
    useHistoryStore.getState().undo();
    expect(useProjectStore.getState().project?.sections.length).toBe(8);
  });

  it('requires confirmation after manual edits unless forced', async () => {
    const backend = new MockBackend();
    backend.seedLoadedAudio(192);
    const sections = useProjectStore.getState().project?.sections ?? [];
    const verse = sections[1];
    if (!verse) throw new Error('demo verse missing');
    renameSectionById(verse.id, 'Manuell');
    expect(await analyzeStructureFlow(backend)).toBe('needsConfirmation');
    expect(await analyzeStructureFlow(backend, { force: true })).toBe('done');
    expect(useProjectStore.getState().sectionsManuallyEdited).toBe(false);
  });

  it('never applies a stale result to a newly imported project (S06c)', async () => {
    // The first structure analysis behaves like a backend whose result is
    // already on its way back when the user imports another beat.
    class RacingBackend extends MockBackend {
      resolveStale: ((result: StructureAnalysis) => void) | null = null;
      override analyzeStructure(grid: Parameters<MockBackend['analyzeStructure']>[0]) {
        if (!this.resolveStale) {
          return new Promise<StructureAnalysis>((resolve) => {
            this.resolveStale = resolve;
          });
        }
        return super.analyzeStructure(grid);
      }
    }
    const backend = new RacingBackend();
    backend.seedLoadedAudio(192);
    const grid = useProjectStore.getState().project?.grid;
    if (!grid) throw new Error('demo grid missing');
    const flow = analyzeStructureFlow(backend, { force: true });
    expect(await importBeatFromPath(backend, 'C:/Beats/neu.mp3')).toBe(true);
    const stale = createMockStructureAnalysis(grid, 192);
    backend.resolveStale?.({
      ...stale,
      sections: stale.sections.map((section) => ({ ...section, kind: 'drop' })),
    });
    expect(await flow).toBe('cancelled');
    const sections = useProjectStore.getState().project?.sections ?? [];
    expect(sections.some((section) => section.kind === 'drop')).toBe(false);
  });

  it('undo of a structure analysis restores the previous vocal space/key data', () => {
    const grid = useProjectStore.getState().project?.grid;
    if (!grid) throw new Error('demo grid missing');
    const first = createMockStructureAnalysis(grid, 192);
    applyStructureAnalysis(first);
    const second = { ...createMockStructureAnalysis(grid, 192), key: null };
    applyStructureAnalysis(second);
    expect(useAudioStore.getState().structureResult).toBe(second);
    useHistoryStore.getState().undo();
    expect(useAudioStore.getState().structureResult).toBe(first);
  });
});
