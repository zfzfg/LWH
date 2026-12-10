import { create } from 'zustand';
import type { WordAt } from '@/lib/rhyme/word-at';

export interface CursorWord extends WordAt {
  sectionId: string;
}

interface RhymeUiState {
  /** Word under the cursor of the focused editor (drives the rhyme tab). */
  cursorWord: CursorWord | null;
  /** Pinned rhyme-tab query; while set, the cursor word no longer follows. */
  pinnedWord: string | null;
  /** Bumped after a user-dictionary change; editors re-analyse (S11). */
  lexiconNonce: number;
  setCursorWord: (word: CursorWord | null) => void;
  setPinnedWord: (word: string | null) => void;
  bumpLexicon: () => void;
}

/** Session state shared by the editor and the inspector's rhyme tab (S11). */
export const useRhymeStore = create<RhymeUiState>((set) => ({
  cursorWord: null,
  pinnedWord: null,
  lexiconNonce: 0,
  bumpLexicon: () => {
    set((s) => ({ lexiconNonce: s.lexiconNonce + 1 }));
  },
  setCursorWord: (word) => {
    set((s) => {
      const cur = s.cursorWord;
      if (
        cur !== null &&
        word !== null &&
        cur.sectionId === word.sectionId &&
        cur.word === word.word &&
        cur.from === word.from &&
        cur.line === word.line
      ) {
        return s;
      }
      if (cur === word) return s;
      return { cursorWord: word };
    });
  },
  setPinnedWord: (pinnedWord) => {
    set({ pinnedWord });
  },
}));
