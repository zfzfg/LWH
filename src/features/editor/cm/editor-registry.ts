import type { EditorView } from '@codemirror/view';

// NOTE (S16): no `@codemirror/state` value import here on purpose – this
// registry is imported by eager code (undo router, AI/Rhymes tabs), and a
// value import would pull the whole editor vendor chunk into the start-up
// load. Selections use the plain `{ anchor }` spec form instead.

/**
 * Mounted section editors by section id (S07). Used by the undo router,
 * find/replace, section navigation and the playing-line marker – all outside
 * React so nothing re-renders per keystroke or per frame.
 */
const views = new Map<string, EditorView>();
const listeners = new Set<() => void>();

export function registerEditor(sectionId: string, view: EditorView): () => void {
  views.set(sectionId, view);
  for (const listener of listeners) listener();
  return () => {
    if (views.get(sectionId) === view) views.delete(sectionId);
    for (const listener of listeners) listener();
  };
}

export function editorFor(sectionId: string): EditorView | undefined {
  return views.get(sectionId);
}

export function allEditors(): ReadonlyMap<string, EditorView> {
  return views;
}

/** Called when editors mount/unmount. */
export function onEditorsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The section editor that has focus, if any. */
export function focusedEditor(): { sectionId: string; view: EditorView } | null {
  for (const [sectionId, view] of views) {
    if (view.hasFocus) return { sectionId, view };
  }
  return null;
}

/**
 * Replaces an exact range of one section editor with `text` (rhyme/synonym
 * suggestion from the inspector, S11). Undoable through the editor history.
 */
export function replaceRangeInEditor(
  sectionId: string,
  from: number,
  to: number,
  text: string,
): boolean {
  const view = views.get(sectionId);
  if (!view) return false;
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
    userEvent: 'input.rhymeReplace',
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

/**
 * Inserts `text` at the cursor of the focused editor (or the given section's
 * editor), replacing a non-empty selection. Returns false without a target.
 */
export function insertAtCursor(sectionId: string | null, text: string): boolean {
  const target = (sectionId ? views.get(sectionId) : undefined) ?? focusedEditor()?.view;
  if (!target) return false;
  const { from, to } = target.state.selection.main;
  target.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
    userEvent: 'input.rhymeInsert',
    scrollIntoView: true,
  });
  target.focus();
  return true;
}

/**
 * Focuses a section editor with the cursor at its start or end; `column`
 * keeps the horizontal position when moving between sections with ↑/↓.
 */
export function focusSectionEditor(
  sectionId: string,
  where: 'start' | 'end',
  column?: number,
): boolean {
  const view = views.get(sectionId);
  if (!view) return false;
  const line =
    where === 'start' ? view.state.doc.line(1) : view.state.doc.line(view.state.doc.lines);
  const offset =
    column === undefined ? (where === 'start' ? 0 : line.length) : Math.min(column, line.length);
  view.dispatch({
    selection: { anchor: line.from + offset },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}
