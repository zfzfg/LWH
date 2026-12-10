import type * as CodeMirrorCommandsModule from '@codemirror/commands';
import { useEffect, useState } from 'react';
import { focusedEditor } from '@/features/editor/cm/editor-registry';
import type { Backend } from '@/lib/backend';
import { focusedTextEntry, pasteIntoFocused, runEditAction } from '@/lib/edit-commands';
import { usePlatform } from '@/lib/platform';
import { useCommand } from '@/lib/shortcuts/command-bus';
import {
  clearRecentProjects,
  exportProjectPackage,
  newProjectAction,
  openProjectDialog,
  saveProject,
  saveProjectAs,
  useProjectLifecycleStore,
} from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import { topRedoLabelKey, topUndoLabelKey, useHistoryStore } from '@/store/historyStore';

// CodeMirror commands load lazily with the editor (S16): this app-level
// module must not pull the editor vendor chunk into the start-up load. By
// the time an editor is focused, the chunk is already cached from the
// workspace, so the import resolves immediately.
let codeMirrorCommands: Promise<typeof CodeMirrorCommandsModule> | null = null;
function loadCodeMirrorCommands() {
  codeMirrorCommands ??= import('@codemirror/commands');
  return codeMirrorCommands;
}

/**
 * Commands that exist independently of an open project: settings, quit, edit
 * routing, window and help actions. Project commands register in their features.
 */
export function useAppCommands(
  backend: Backend,
  openShortcuts: () => void,
  openExport: () => void = () => undefined,
  openGuide: () => void = () => undefined,
): void {
  const platform = usePlatform();
  const mac = platform === 'macos';
  const windows = platform === 'windows';
  const hasProject = useProjectStore((s) => s.project !== null);
  const hasRecents = useProjectLifecycleStore((s) => s.recents.length > 0);
  const canUndo = useHistoryStore((s) => s.undoStack.length > 0);
  const canRedo = useHistoryStore((s) => s.redoStack.length > 0);
  const undoLabelKey = useHistoryStore((s) => s.undoStack[s.undoStack.length - 1]?.undoLabelKey);
  const redoLabelKey = useHistoryStore((s) => s.redoStack[s.redoStack.length - 1]?.redoLabelKey);
  // Keep Undo/Redo enabled while a text field is focused (native text undo),
  // even when the global history is empty.
  const [textFocused, setTextFocused] = useState(() => focusedTextEntry());
  useEffect(() => {
    const sync = () => {
      setTextFocused(focusedTextEntry());
    };
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', sync);
    return () => {
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', sync);
    };
  }, []);

  useCommand('app.settings', () => backend.openSettingsWindow());
  useCommand('app.quit', () => backend.quit());
  useCommand('file.new', () => {
    newProjectAction(backend);
  });
  useCommand('file.open', () => {
    openProjectDialog(backend);
  });
  useCommand('file.save', () => void saveProject(backend), { enabled: hasProject });
  useCommand('file.saveAs', () => void saveProjectAs(backend), { enabled: hasProject });
  useCommand('file.export', openExport, { enabled: hasProject });
  useCommand('file.exportPackage', () => void exportProjectPackage(backend), {
    enabled: hasProject,
  });
  useCommand('file.clearRecent', () => void clearRecentProjects(backend), { enabled: hasRecents });
  useCommand('file.closeWindow', () => backend.closeWindow(), { enabled: mac });

  // Undo/redo router (D21): a focused section editor uses its CodeMirror
  // history (S07), another text field its native history, everything else
  // the global history. Menu items name the action and are disabled when
  // their stack is empty (and no text field owns the key).
  useCommand(
    'edit.undo',
    async () => {
      const editor = focusedEditor();
      if (editor) {
        const { undo } = await loadCodeMirrorCommands();
        undo(editor.view);
      } else if (focusedTextEntry()) runEditAction('undo');
      else useHistoryStore.getState().undo();
    },
    { enabled: canUndo || textFocused, labelKey: undoLabelKey ?? topUndoLabelKey() },
  );
  useCommand(
    'edit.redo',
    async () => {
      const editor = focusedEditor();
      if (editor) {
        const { redo } = await loadCodeMirrorCommands();
        redo(editor.view);
      } else if (focusedTextEntry()) runEditAction('redo');
      else useHistoryStore.getState().redo();
    },
    { enabled: canRedo || textFocused, labelKey: redoLabelKey ?? topRedoLabelKey() },
  );
  // Windows only: menu items for the clipboard (macOS/Linux use predefined items).
  useCommand('edit.cut', () => void runEditAction('cut'), { enabled: windows });
  useCommand('edit.copy', () => void runEditAction('copy'), { enabled: windows });
  useCommand('edit.paste', () => pasteIntoFocused(), { enabled: windows });
  useCommand('edit.selectAll', () => void runEditAction('selectAll'), { enabled: windows });

  useCommand('view.fullscreen', () => backend.toggleFullscreen(), { enabled: !mac });
  useCommand('window.minimize', () => backend.minimizeWindow(), { enabled: !mac });
  useCommand('window.maximize', () => backend.toggleMaximizeWindow(), { enabled: !mac });

  useCommand('help.shortcuts', openShortcuts);
  useCommand('help.userGuide', openGuide);
  useCommand('help.openLogFolder', () => backend.openFolder('logs'));
}
