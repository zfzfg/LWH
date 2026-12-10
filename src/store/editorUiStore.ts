import { create } from 'zustand';
import type { FlowTarget } from '@/lib/backend/bindings';
import type { FindOptions } from '@/lib/editor/find';

export type FindMode = 'find' | 'replace';

interface EditorUiState {
  /** Lyrics follow the playhead (scroll only; cursor and focus never move). */
  followLyrics: boolean;
  /** Find bar state (S07). */
  find: { open: boolean; mode: FindMode; nonce: number };
  /** Search options (persisted per project in S09, B20). */
  findOptions: FindOptions;
  /** Flow density target of the open project (S11, persisted in `project.ui`). */
  flowTarget: FlowTarget;
  setFollowLyrics: (follow: boolean) => void;
  setFindOptions: (options: Partial<FindOptions>) => void;
  setFlowTarget: (target: FlowTarget) => void;
  openFind: (mode: FindMode) => void;
  closeFind: () => void;
}

/** Session UI state of the lyrics editor (persisted in `project.ui` on save, S09). */
export const useEditorUiStore = create<EditorUiState>((set) => ({
  followLyrics: true,
  find: { open: false, mode: 'find', nonce: 0 },
  findOptions: { caseSensitive: false, wholeWord: false },
  flowTarget: 'normal',
  setFlowTarget: (flowTarget) => {
    set({ flowTarget });
  },
  setFollowLyrics: (followLyrics) => {
    set({ followLyrics });
  },
  setFindOptions: (options) => {
    set((s) => ({ findOptions: { ...s.findOptions, ...options } }));
  },
  openFind: (mode) => {
    // The nonce re-focuses the search field when the bar is already open.
    set((s) => ({ find: { open: true, mode, nonce: s.find.nonce + 1 } }));
  },
  closeFind: () => {
    set((s) => ({ find: { ...s.find, open: false } }));
  },
}));
