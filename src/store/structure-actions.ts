import type { Backend } from '@/lib/backend';
import type { OrphanedLyric, Project, Section, SectionKind } from '@/lib/project/types';
import { barStartSec } from '@/lib/project/types';
import {
  changeSectionKind,
  defaultSectionName,
  deleteSection,
  insertSectionAfter,
  mergeSectionWithNext,
  moveBoundary,
  renameSection,
  splitSectionAtBar,
} from '@/lib/structure/section-ops';
import { setLoopRange } from './audioStore';
import { useHistoryStore, type HistoryEntry } from './historyStore';
import { restoreSectionsKeepingText, useProjectStore } from './projectStore';

/** i18n label pairs for section edits (complete menu texts, see HistoryEntry). */
export const SECTION_HISTORY_LABELS = {
  split: { undo: 'history.undoSplitSection', redo: 'history.redoSplitSection' },
  merge: { undo: 'history.undoMergeSection', redo: 'history.redoMergeSection' },
  insert: { undo: 'history.undoInsertSection', redo: 'history.redoInsertSection' },
  rename: { undo: 'history.undoRenameSection', redo: 'history.redoRenameSection' },
  delete: { undo: 'history.undoDeleteSection', redo: 'history.redoDeleteSection' },
  moveBoundary: { undo: 'history.undoMoveBoundary', redo: 'history.redoMoveBoundary' },
  kind: { undo: 'history.undoSectionKind', redo: 'history.redoSectionKind' },
  barsPerLine: { undo: 'history.undoBarsPerLine', redo: 'history.redoBarsPerLine' },
  assignOrphan: { undo: 'history.undoAssignOrphan', redo: 'history.redoAssignOrphan' },
  discardOrphan: { undo: 'history.undoDiscardOrphan', redo: 'history.redoDiscardOrphan' },
  replaceAll: { undo: 'history.undoReplaceAll', redo: 'history.redoReplaceAll' },
  recordTiming: { undo: 'history.undoRecordTiming', redo: 'history.redoRecordTiming' },
  clearTiming: { undo: 'history.undoClearTiming', redo: 'history.redoClearTiming' },
  removeLineTiming: { undo: 'history.undoRemoveLineTiming', redo: 'history.redoRemoveLineTiming' },
  nudgeTiming: { undo: 'history.undoNudgeTiming', redo: 'history.redoNudgeTiming' },
} as const;

export type SectionHistoryKind = keyof typeof SECTION_HISTORY_LABELS;

interface SectionsSnapshot {
  sections: Section[];
  orphanedLyrics: OrphanedLyric[];
  sectionsManuallyEdited: boolean;
}

function snapshot(project: Project): SectionsSnapshot {
  return {
    sections: project.sections.map((s) => ({ ...s, timing: s.timing.map((t) => ({ ...t })) })),
    orphanedLyrics: project.orphanedLyrics.map((o) => ({ ...o })),
    sectionsManuallyEdited: useProjectStore.getState().sectionsManuallyEdited,
  };
}

function restore(snap: SectionsSnapshot): void {
  useProjectStore.getState().setSections(
    snap.sections.map((s) => ({ ...s, timing: s.timing.map((t) => ({ ...t })) })),
    snap.orphanedLyrics.map((o) => ({ ...o })),
  );
  useProjectStore.getState().setSectionsManuallyEdited(snap.sectionsManuallyEdited);
}

/** Undo/redo restore that keeps text typed since (see `restoreSectionsKeepingText`). */
function restoreFromHistory(snap: SectionsSnapshot, expected: SectionsSnapshot): void {
  restoreSectionsKeepingText(snap.sections, snap.orphanedLyrics, expected.sections);
  useProjectStore.getState().setSectionsManuallyEdited(snap.sectionsManuallyEdited);
}

export { defaultSectionName };

/** Occurrence-aware default name for a new/changed section in a section list. */
export function nextDefaultName(
  kind: SectionKind,
  sections: readonly Section[],
  excludeId?: string,
): string {
  const count = sections.filter((s) => s.kind === kind && s.id !== excludeId).length + 1;
  return defaultSectionName(kind, count);
}

/**
 * Applies one section edit as a named global-history entry (plan D21):
 * captures before/after snapshots, marks the structure manually edited,
 * flashes the affected section and keeps the selection sensible.
 */
export function applySectionEdit(
  kind: SectionHistoryKind,
  nextSections: Section[],
  options: {
    orphanedLyrics?: OrphanedLyric[];
    highlightSectionId?: string | null;
    selectSectionId?: string | null;
    /** `false` for text-only edits (keeps the "structure edited" flag). */
    structural?: boolean;
  } = {},
): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const before = snapshot(project);
  const after: SectionsSnapshot = {
    sections: nextSections.map((s) => ({ ...s, timing: s.timing.map((t) => ({ ...t })) })),
    orphanedLyrics: (options.orphanedLyrics ?? project.orphanedLyrics).map((o) => ({ ...o })),
    sectionsManuallyEdited: options.structural === false ? before.sectionsManuallyEdited : true,
  };
  restore(after);
  if (options.selectSectionId !== undefined) {
    useProjectStore.getState().setSelectedSection(options.selectSectionId);
  } else if (options.highlightSectionId) {
    useProjectStore.getState().setSelectedSection(options.highlightSectionId);
  }
  useProjectStore.getState().flashSection(options.highlightSectionId ?? null);

  const labels = SECTION_HISTORY_LABELS[kind];
  const entry: HistoryEntry = {
    undoLabelKey: labels.undo,
    redoLabelKey: labels.redo,
    undo: () => {
      restoreFromHistory(before, after);
    },
    redo: () => {
      restoreFromHistory(after, before);
    },
  };
  useHistoryStore.getState().push(entry);
  return true;
}

function currentSections(): Section[] {
  return useProjectStore.getState().project?.sections ?? [];
}

/** Splits `sectionId` at 0-based bar `atBar`; returns the new second section id. */
export function splitSection(sectionId: string, atBar: number): string | null {
  const target = currentSections().find((s) => s.id === sectionId);
  if (!target || atBar <= target.startBar || atBar >= target.startBar + target.barCount) {
    return null;
  }
  const next = splitSectionAtBar(currentSections(), atBar, (kind, all) =>
    nextDefaultName(kind, all),
  );
  if (!next) return null;
  const second = next.find((s) => s.startBar === atBar);
  void applySectionEdit('split', next, {
    highlightSectionId: second?.id ?? null,
    selectSectionId: second?.id ?? null,
  });
  return second?.id ?? null;
}

/** Merges a section with the following one. */
export function mergeWithNextSection(sectionId: string): boolean {
  const next = mergeSectionWithNext(currentSections(), sectionId);
  if (!next) return false;
  return applySectionEdit('merge', next, { highlightSectionId: sectionId });
}

/** Inserts a new empty section after `sectionId` (takes its second half). */
export function insertAfterSection(sectionId: string, kind: SectionKind = 'verse'): string | null {
  const next = insertSectionAfter(currentSections(), sectionId, kind, (k, all) =>
    nextDefaultName(k, all),
  );
  if (!next) return null;
  const index = currentSections().findIndex((s) => s.id === sectionId);
  const result = next[index + 1];
  void applySectionEdit('insert', next, {
    highlightSectionId: result?.id ?? null,
    selectSectionId: result?.id ?? null,
  });
  return result?.id ?? null;
}

/**
 * Deletes a section; its lyrics (when non-empty) move to `orphanedLyrics`
 * so work is never lost (plan S07 prepares the UI, S06 keeps the data safe).
 */
export function deleteSectionById(sectionId: string): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const result = deleteSection(project.sections, sectionId);
  if (!result) return false;
  const orphaned =
    result.removed.lyrics.trim().length > 0
      ? [
          ...project.orphanedLyrics,
          {
            fromSectionName: result.removed.name,
            text: result.removed.lyrics,
            removedAt: new Date().toISOString(),
          },
        ]
      : project.orphanedLyrics;
  const highlightId =
    project.sections[
      Math.min(
        project.sections.findIndex((s) => s.id === sectionId) + 1,
        result.sections.length - 1,
      )
    ]?.id ??
    result.sections[0]?.id ??
    null;
  return applySectionEdit('delete', result.sections, {
    orphanedLyrics: orphaned,
    highlightSectionId: highlightId,
  });
}

/** Renames a section. */
export function renameSectionById(sectionId: string, name: string): boolean {
  const next = renameSection(currentSections(), sectionId, name);
  if (!next) return false;
  return applySectionEdit('rename', next, { highlightSectionId: sectionId });
}

/**
 * Changes a section's kind. When the name still is the auto-generated default
 * for the old kind, it is regenerated for the new kind; custom names stay.
 */
export function changeSectionKindById(sectionId: string, kind: SectionKind): boolean {
  const sections = currentSections();
  const target = sections.find((s) => s.id === sectionId);
  if (!target) return false;
  const next = changeSectionKind(sections, sectionId, kind);
  if (!next) return false;
  const occurrenceBefore = sections.filter(
    (s) => s.kind === target.kind && s.startBar <= target.startBar,
  ).length;
  const isDefault = target.name === defaultSectionName(target.kind, occurrenceBefore);
  if (isDefault) {
    const renamed = next.find((s) => s.id === sectionId);
    if (renamed) renamed.name = nextDefaultName(kind, next, sectionId);
  }
  return applySectionEdit('kind', next, { highlightSectionId: sectionId });
}

/** Moves the boundary after section `boundaryIndex` to 0-based bar `newBar`. */
export function moveSectionBoundary(boundaryIndex: number, newBar: number): boolean {
  const next = moveBoundary(currentSections(), boundaryIndex, newBar);
  if (!next) return false;
  return applySectionEdit('moveBoundary', next, {
    highlightSectionId: currentSections()[boundaryIndex]?.id ?? null,
  });
}

/** Start/end seconds of a section under the project grid. */
export function sectionTimeRange(
  project: Project,
  section: Section,
): { startSec: number; endSec: number } | null {
  const grid = project.grid;
  if (!grid) return null;
  return {
    startSec: barStartSec(grid, section.startBar),
    endSec: barStartSec(grid, section.startBar + section.barCount),
  };
}

/** Loops the given section (sets and enables the loop range to its bars). */
export async function loopSectionById(backend: Backend, sectionId: string): Promise<void> {
  const project = useProjectStore.getState().project;
  if (!project?.grid) return;
  const section = project.sections.find((s) => s.id === sectionId);
  const range = section ? sectionTimeRange(project, section) : null;
  if (!range) return;
  await setLoopRange(backend, { ...range, enabled: true });
}
