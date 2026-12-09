import { create } from 'zustand';
import type { Grid, OrphanedLyric, Project, Section } from '@/lib/project/types';
import { useHistoryStore } from './historyStore';

interface ProjectState {
  /** The open project, `null` on the welcome screen. */
  project: Project | null;
  /** Selected section (sidebar/timeline focus), `null` when none. */
  selectedSectionId: string | null;
  /** Section briefly highlighted after an edit (plan §3.2, S06). */
  highlightedSectionId: string | null;
  /** Inline-rename request from menu/context actions (nonce = request id). */
  renameRequest: { sectionId: string; nonce: number } | null;
  /** True once the user edited sections manually (re-analysis confirms). */
  sectionsManuallyEdited: boolean;
  open: (project: Project) => void;
  close: () => void;
  /** Replaces the musical grid (S05 analysis results and edits). */
  setGrid: (grid: Grid | null) => void;
  /** Replaces sections (and optionally orphaned lyrics) after an edit. */
  setSections: (sections: Section[], orphanedLyrics?: OrphanedLyric[]) => void;
  setSelectedSection: (sectionId: string | null) => void;
  /** Highlights a section for ~1.2 s (no animation loop, just a ring). */
  flashSection: (sectionId: string | null) => void;
  requestRenameSection: (sectionId: string) => void;
  setSectionsManuallyEdited: (edited: boolean) => void;
}

let flashTimer: ReturnType<typeof setTimeout> | null = null;
let renameNonce = 0;

/**
 * The open project (in memory). S03 creates projects from imported audio, S09
 * adds files, dirty state and undo integration.
 */
export const useProjectStore = create<ProjectState>((set) => ({
  project: null,
  selectedSectionId: null,
  highlightedSectionId: null,
  renameRequest: null,
  sectionsManuallyEdited: false,
  open: (project) => {
    useHistoryStore.getState().clear();
    if (flashTimer) clearTimeout(flashTimer);
    set({
      project,
      selectedSectionId: project.sections[0]?.id ?? null,
      highlightedSectionId: null,
      renameRequest: null,
      sectionsManuallyEdited: false,
    });
  },
  close: () => {
    useHistoryStore.getState().clear();
    if (flashTimer) clearTimeout(flashTimer);
    set({
      project: null,
      selectedSectionId: null,
      highlightedSectionId: null,
      renameRequest: null,
      sectionsManuallyEdited: false,
    });
  },
  setGrid: (grid) => {
    set((s) =>
      s.project
        ? {
            project: {
              ...s.project,
              grid,
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
          }
        : s,
    );
  },
  setSections: (sections, orphanedLyrics) => {
    set((s) =>
      s.project
        ? {
            project: {
              ...s.project,
              sections,
              ...(orphanedLyrics ? { orphanedLyrics } : {}),
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
            selectedSectionId:
              s.selectedSectionId && sections.some((sec) => sec.id === s.selectedSectionId)
                ? s.selectedSectionId
                : (sections[0]?.id ?? null),
          }
        : s,
    );
  },
  setSelectedSection: (sectionId) => {
    set({ selectedSectionId: sectionId });
  },
  flashSection: (sectionId) => {
    if (flashTimer) clearTimeout(flashTimer);
    set({ highlightedSectionId: sectionId });
    if (sectionId) {
      flashTimer = setTimeout(() => {
        if (useProjectStore.getState().highlightedSectionId === sectionId) {
          useProjectStore.setState({ highlightedSectionId: null });
        }
      }, 1200);
    }
  },
  requestRenameSection: (sectionId) => {
    renameNonce += 1;
    set({ renameRequest: { sectionId, nonce: renameNonce }, selectedSectionId: sectionId });
  },
  setSectionsManuallyEdited: (edited) => {
    set({ sectionsManuallyEdited: edited });
  },
}));
