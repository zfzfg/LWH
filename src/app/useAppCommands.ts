import type { Backend } from '@/lib/backend';
import { focusedTextEntry, pasteIntoFocused, runEditAction } from '@/lib/edit-commands';
import { usePlatform } from '@/lib/platform';
import { useCommand } from '@/lib/shortcuts/command-bus';

/**
 * Commands that exist independently of an open project: settings, quit, edit
 * routing, window and help actions. Project commands register in their features.
 */
export function useAppCommands(backend: Backend, openShortcuts: () => void): void {
  const platform = usePlatform();
  const mac = platform === 'macos';
  const windows = platform === 'windows';

  useCommand('app.settings', () => backend.openSettingsWindow());
  useCommand('app.quit', () => backend.quit());
  useCommand('file.closeWindow', () => backend.closeWindow(), { enabled: mac });

  // Undo/redo: text fields first; the global history follows in S05 (D21).
  useCommand('edit.undo', () => {
    if (focusedTextEntry()) runEditAction('undo');
  });
  useCommand('edit.redo', () => {
    if (focusedTextEntry()) runEditAction('redo');
  });
  // Windows only: menu items for the clipboard (macOS/Linux use predefined items).
  useCommand('edit.cut', () => void runEditAction('cut'), { enabled: windows });
  useCommand('edit.copy', () => void runEditAction('copy'), { enabled: windows });
  useCommand('edit.paste', () => pasteIntoFocused(), { enabled: windows });
  useCommand('edit.selectAll', () => void runEditAction('selectAll'), { enabled: windows });

  useCommand('view.fullscreen', () => backend.toggleFullscreen(), { enabled: !mac });
  useCommand('window.minimize', () => backend.minimizeWindow(), { enabled: !mac });
  useCommand('window.maximize', () => backend.toggleMaximizeWindow(), { enabled: !mac });

  useCommand('help.shortcuts', openShortcuts);
  useCommand('help.openLogFolder', () => backend.openFolder('logs'));
}
