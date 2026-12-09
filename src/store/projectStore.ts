import { create } from 'zustand';
import type { Grid, Project } from '@/lib/project/types';
import { useHistoryStore } from './historyStore';

interface ProjectState {
  /** The open project, `null` on the welcome screen. */
  project: Project | null;
  open: (project: Project) => void;
  close: () => void;
  /** Replaces the musical grid (S05 analysis results and edits). */
  setGrid: (grid: Grid | null) => void;
}

/**
 * The open project (in memory). S03 creates projects from imported audio, S09
 * adds files, dirty state and undo integration.
 */
export const useProjectStore = create<ProjectState>((set) => ({
  project: null,
  open: (project) => {
    useHistoryStore.getState().clear();
    set({ project });
  },
  close: () => {
    useHistoryStore.getState().clear();
    set({ project: null });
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
}));
