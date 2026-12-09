import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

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
    selection: EditorSelection.cursor(line.from + offset),
    scrollIntoView: true,
  });
  view.focus();
  return true;
}
