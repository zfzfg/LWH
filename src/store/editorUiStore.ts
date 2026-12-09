import { create } from 'zustand';

export type FindMode = 'find' | 'replace';

interface EditorUiState {
  /** Lyrics follow the playhead (scroll only; cursor and focus never move). */
  followLyrics: boolean;
  /** Find bar state (S07). */
  find: { open: boolean; mode: FindMode; nonce: number };
  setFollowLyrics: (follow: boolean) => void;
  openFind: (mode: FindMode) => void;
  closeFind: () => void;
}

/** Session UI state of the lyrics editor (not persisted). */
export const useEditorUiStore = create<EditorUiState>((set) => ({
  followLyrics: true,
  find: { open: false, mode: 'find', nonce: 0 },
  setFollowLyrics: (followLyrics) => {
    set({ followLyrics });
  },
  openFind: (mode) => {
    // The nonce re-focuses the search field when the bar is already open.
    set((s) => ({ find: { open: true, mode, nonce: s.find.nonce + 1 } }));
  },
  closeFind: () => {
    set((s) => ({ find: { ...s.find, open: false } }));
  },
}));
