import type { EditorView } from '@codemirror/view';
import type { AiTask } from '@/lib/backend/types';

/** How an AI suggestion lands in the editor (plan S12 tasks). */
export type AiInsertMode = 'nextLine' | 'completeAtCursor' | 'replaceLine' | 'replaceWord';

/** Insert mode per task; `custom` inserts at the cursor like a completion. */
export function insertModeForTask(task: AiTask): AiInsertMode {
  switch (task) {
    case 'nextLine':
      return 'nextLine';
    case 'completeLine':
    case 'custom':
      return 'completeAtCursor';
    case 'rewriteLine':
      return 'replaceLine';
    case 'rhymesInContext':
      return 'replaceWord';
  }
}

const WORD_CHAR = /[\p{L}\p{N}'’]/u;

/** Word range around `position` in `text` (absolute doc offsets), if any. */
export function wordRangeAt(
  text: string,
  position: number,
  lineFrom: number,
): { from: number; to: number } | null {
  const column = Math.min(Math.max(position - lineFrom, 0), text.length);
  let start = column;
  let end = column;
  const isWordChar = (index: number) => {
    const char = text[index];
    return char !== undefined && WORD_CHAR.test(char);
  };
  while (start > 0 && isWordChar(start - 1)) start -= 1;
  while (end < text.length && isWordChar(end)) end += 1;
  if (start === end) return null;
  return { from: lineFrom + start, to: lineFrom + end };
}

/**
 * Inserts one AI suggestion into `view` as a single undoable transaction
 * (`userEvent: "input.ai"`, plan S12). Returns false without a change.
 */
export function insertAiSuggestion(
  view: EditorView,
  mode: AiInsertMode,
  text: string,
  wordRange?: { from: number; to: number } | null,
): boolean {
  const value = text.trim();
  if (value === '') return false;
  const state = view.state;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  let from: number;
  let to: number;
  let insert: string;
  switch (mode) {
    case 'nextLine': {
      if (line.text.trim() === '') {
        from = line.from;
        to = line.to;
        insert = value;
      } else {
        from = line.to;
        to = line.to;
        insert = `\n${value}`;
      }
      break;
    }
    case 'completeAtCursor': {
      from = state.selection.main.from;
      to = state.selection.main.to;
      insert = text;
      break;
    }
    case 'replaceLine': {
      from = line.from;
      to = line.to;
      insert = value;
      break;
    }
    case 'replaceWord': {
      const range = wordRange ?? wordRangeAt(line.text, head, line.from);
      if (!range) return false;
      from = range.from;
      to = range.to;
      insert = value;
      break;
    }
  }
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent: 'input.ai',
    scrollIntoView: true,
  });
  view.focus();
  return true;
}
