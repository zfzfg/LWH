import { create } from 'zustand';
import type { Grid, OrphanedLyric, Project, ProjectMeta, Section, Take } from '@/lib/project/types';
import { useHistoryStore } from './historyStore';

interface ProjectState {
  /** The open project, `null` on the welcome screen. */
  project: Project | null;
  /** Path to the `.lwh` file on disk (`null` for unsaved/demo projects, S09). */
  filePath: string | null;
  /** Whether the project has unsaved edits (S09). */
  dirty: boolean;
  /** Selected section (sidebar/timeline focus), `null` when none. */
  selectedSectionId: string | null;
  /** Section briefly highlighted after an edit (plan §3.2, S06). */
  highlightedSectionId: string | null;
  /** Inline-rename request from menu/context actions (nonce = request id). */
  renameRequest: { sectionId: string; nonce: number } | null;
  /** True once the user edited sections manually (re-analysis confirms). */
  sectionsManuallyEdited: boolean;
  open: (project: Project, options?: { filePath?: string | null; dirty?: boolean }) => void;
  close: () => void;
  /**
   * Records a completed save (updates path, relativePath and clears `dirty`).
   * With `basedOn` (the in-memory project the save started from), edits made
   * while the save was running survive: only `audio.relativePath` is taken
   * from the saved copy and the project stays dirty (S13b).
   */
  markSaved: (project: Project, filePath: string, basedOn?: Project) => void;
  /** Marks a persisted project property outside the content as changed (S13b). */
  markChanged: () => void;
  setDirty: (dirty: boolean) => void;
  /** Replaces the musical grid (S05 analysis results and edits). */
  setGrid: (grid: Grid | null, options?: { markDirty?: boolean }) => void;
  /** Replaces sections (and optionally orphaned lyrics) after an edit. */
  setSections: (
    sections: Section[],
    orphanedLyrics?: OrphanedLyric[],
    options?: { markDirty?: boolean },
  ) => void;
  /**
   * Replaces one section's lyrics (S07 editor). No history entry: text undo
   * lives in the section's CodeMirror history (D21). `timing` replaces the
   * section's overrides (they move with their lines, S08).
   */
  setSectionLyrics: (sectionId: string, lyrics: string, timing?: Section['timing']) => void;
  /** Replaces the free notes (sidebar). */
  setNotes: (notes: string) => void;
  /** Replaces the scratch takes (S13; metadata only — WAVs live on disk). */
  setTakes: (takes: Take[]) => void;
  /** Replaces project metadata (song info, S07). */
  setMeta: (meta: ProjectMeta) => void;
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
  filePath: null,
  dirty: false,
  selectedSectionId: null,
  highlightedSectionId: null,
  renameRequest: null,
  sectionsManuallyEdited: false,
  open: (project, options) => {
    useHistoryStore.getState().clear();
    if (flashTimer) clearTimeout(flashTimer);
    // Older files/recovery snapshots predate takes (S13) — normalize once
    // at the store boundary so every consumer can assume an array.
    const rawTakes: unknown = (project as { takes?: unknown }).takes;
    const normalized = Array.isArray(rawTakes) ? project : { ...project, takes: [] };
    set({
      project: normalized,
      filePath: options?.filePath ?? null,
      dirty: options?.dirty ?? false,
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
      filePath: null,
      dirty: false,
      selectedSectionId: null,
      highlightedSectionId: null,
      renameRequest: null,
      sectionsManuallyEdited: false,
    });
  },
  markSaved: (project, filePath, basedOn) => {
    set((s) => {
      if (basedOn && s.project && s.project !== basedOn && s.project.id === project.id) {
        return {
          project: {
            ...s.project,
            audio: { ...s.project.audio, relativePath: project.audio.relativePath },
          },
          filePath,
          dirty: true,
        };
      }
      return { project, filePath, dirty: false };
    });
  },
  markChanged: () => {
    set((s) =>
      s.project
        ? {
            project: {
              ...s.project,
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
            dirty: true,
          }
        : {},
    );
  },
  setDirty: (dirty) => {
    set({ dirty });
  },
  setGrid: (grid, options) => {
    set((s) =>
      s.project
        ? {
            project: {
              ...s.project,
              grid,
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
            dirty: options?.markDirty === false ? s.dirty : true,
          }
        : s,
    );
  },
  setSections: (sections, orphanedLyrics, options) => {
    set((s) =>
      s.project
        ? {
            project: {
              ...s.project,
              sections,
              ...(orphanedLyrics ? { orphanedLyrics } : {}),
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
            dirty: options?.markDirty === false ? s.dirty : true,
            selectedSectionId:
              s.selectedSectionId && sections.some((sec) => sec.id === s.selectedSectionId)
                ? s.selectedSectionId
                : (sections[0]?.id ?? null),
          }
        : s,
    );
  },
  setSectionLyrics: (sectionId, lyrics, timing) => {
    set((s) => {
      if (!s.project) return s;
      const index = s.project.sections.findIndex((sec) => sec.id === sectionId);
      const current = s.project.sections[index];
      if (!current || (current.lyrics === lyrics && timing === undefined)) return s;
      const sections = s.project.sections.slice();
      sections[index] = { ...current, lyrics, ...(timing ? { timing } : {}) };
      return {
        project: {
          ...s.project,
          sections,
          meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
        },
        dirty: true,
      };
    });
  },
  setNotes: (notes) => {
    set((s) =>
      s.project && s.project.notes !== notes
        ? {
            project: {
              ...s.project,
              notes,
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
            dirty: true,
          }
        : s,
    );
  },
  setTakes: (takes) => {
    set((s) =>
      s.project
        ? {
            project: {
              ...s.project,
              takes,
              meta: { ...s.project.meta, modifiedAt: new Date().toISOString() },
            },
            dirty: true,
          }
        : s,
    );
  },
  setMeta: (meta) => {
    set((s) =>
      s.project
        ? {
            project: { ...s.project, meta: { ...meta, modifiedAt: new Date().toISOString() } },
            dirty: true,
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

/**
 * Restores a sections snapshot from the global history without losing text
 * typed since the edit being undone/redone (S07). Text undo lives in the
 * editors, so a structural undo must not roll lyrics back:
 * - a section whose lyrics differ from `expected` (the state the history
 *   entry left behind) keeps its current lyrics;
 * - a section that disappears with the restore but was edited since moves
 *   its text to the orphaned lyrics instead of dropping it.
 */
export function restoreSectionsKeepingText(
  target: readonly Section[],
  targetOrphans: readonly OrphanedLyric[],
  expected: readonly Section[],
): void {
  const current = useProjectStore.getState().project?.sections ?? [];
  const expectedById = new Map(expected.map((s) => [s.id, s.lyrics]));
  const edited = new Map<string, Section>();
  for (const section of current) {
    const before = expectedById.get(section.id);
    if (before === undefined ? section.lyrics !== '' : before !== section.lyrics) {
      edited.set(section.id, section);
    }
  }
  const targetIds = new Set(target.map((s) => s.id));
  const sections = target.map((s) => ({
    ...s,
    lyrics: edited.get(s.id)?.lyrics ?? s.lyrics,
    timing: s.timing.map((t) => ({ ...t })),
  }));
  const removedAt = new Date().toISOString();
  const rescued = [...edited.values()]
    .filter((s) => !targetIds.has(s.id) && s.lyrics.trim() !== '')
    .map((s) => ({ fromSectionName: s.name, text: s.lyrics, removedAt }));
  useProjectStore
    .getState()
    .setSections(sections, [...targetOrphans.map((o) => ({ ...o })), ...rescued]);
}
