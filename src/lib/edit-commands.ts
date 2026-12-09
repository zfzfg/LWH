import { isTextEntry } from '@/lib/shortcuts/keyboard';

/**
 * Edit menu actions for text fields (plan D21: a central router decides by
 * focus). Text fields use the browser's own editing history; the global undo
 * history for grid, structure and timing joins in S05.
 */
export type EditAction = 'undo' | 'redo' | 'cut' | 'copy' | 'selectAll';

export function focusedTextEntry(): boolean {
  return isTextEntry(document.activeElement);
}

export function runEditAction(action: EditAction): boolean {
  // `execCommand` is deprecated but remains the only way to drive the native
  // editing history and clipboard of inputs from a menu item.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  return document.execCommand(action);
}

/** Pastes clipboard text into the focused field (Windows menu item "Paste"). */
export async function pasteIntoFocused(): Promise<void> {
  if (!focusedTextEntry()) return;
  const text = await navigator.clipboard.readText();
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  document.execCommand('insertText', false, text);
}
