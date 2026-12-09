import { create } from 'zustand';
import type { Project } from '@/lib/project/types';

interface ProjectState {
  /** The open project, `null` on the welcome screen. */
  project: Project | null;
  open: (project: Project) => void;
  close: () => void;
}

/**
 * The open project (in memory). S03 creates projects from imported audio, S09
 * adds files, dirty state and undo integration.
 */
export const useProjectStore = create<ProjectState>((set) => ({
  project: null,
  open: (project) => {
    set({ project });
  },
  close: () => {
    set({ project: null });
  },
}));
