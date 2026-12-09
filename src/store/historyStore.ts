import { create } from 'zustand';

/**
 * One reversible edit on the global undo history (plan D21, §3.2).
 * `undoLabelKey`/`redoLabelKey` are complete i18n keys (e.g.
 * `history.undoBpm` = „Rückgängig: BPM ändern“) so the native menu can show
 * the named action without parameters.
 */
export interface HistoryEntry {
  undoLabelKey: string;
  redoLabelKey: string;
  undo: () => void;
  redo: () => void;
}

interface HistoryState {
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  /** Records a just-applied edit; clears the redo stack. */
  push: (entry: HistoryEntry) => void;
  /** Runs the most recent undo, if any. */
  undo: () => void;
  /** Runs the most recent redo, if any. */
  redo: () => void;
  /** Forgets all history (project opened/closed). */
  clear: () => void;
}

/**
 * Global undo/redo history for grid (S05) and later structure/timing edits.
 * Text undo stays with the focused editor (CodeMirror / native fields) and is
 * routed before this history in `useAppCommands`.
 */
export const useHistoryStore = create<HistoryState>((set, get) => ({
  undoStack: [],
  redoStack: [],

  push: (entry) => {
    set((s) => ({ undoStack: [...s.undoStack, entry], redoStack: [] }));
  },

  undo: () => {
    const { undoStack, redoStack } = get();
    const entry = undoStack[undoStack.length - 1];
    if (!entry) return;
    entry.undo();
    set({
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, entry],
    });
  },

  redo: () => {
    const { undoStack, redoStack } = get();
    const entry = redoStack[redoStack.length - 1];
    if (!entry) return;
    entry.redo();
    set({
      undoStack: [...undoStack, entry],
      redoStack: redoStack.slice(0, -1),
    });
  },

  clear: () => {
    set({ undoStack: [], redoStack: [] });
  },
}));

/** i18n key of the action the Undo menu item should name, if any. */
export function topUndoLabelKey(): string | undefined {
  const stack = useHistoryStore.getState().undoStack;
  return stack[stack.length - 1]?.undoLabelKey;
}

/** i18n key of the action the Redo menu item should name, if any. */
export function topRedoLabelKey(): string | undefined {
  const stack = useHistoryStore.getState().redoStack;
  return stack[stack.length - 1]?.redoLabelKey;
}
