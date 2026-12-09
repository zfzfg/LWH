import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { debug, error, info, warn } from '@tauri-apps/plugin-log';
import { platformFromUserAgent } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import { commands } from './bindings';
import { TauriMenu } from './tauri-menu';
import type {
  AppFolder,
  AppInfo,
  Backend,
  LogLevel,
  Settings,
  SettingsPatch,
  SystemAppearance,
  Unlisten,
  WindowKind,
} from './types';

/** Event emitted by Rust after every settings change (`SETTINGS_CHANGED_EVENT`). */
const SETTINGS_CHANGED = 'settings://changed';

const LOGGERS: Record<LogLevel, (message: string) => Promise<void>> = { debug, info, warn, error };

/** Backend talking to the Rust side through the generated, typed IPC bindings. */
export class TauriBackend implements Backend {
  readonly kind = 'tauri' as const;
  readonly window: WindowKind;
  private menu: TauriMenu | null = null;

  constructor() {
    this.window = getCurrentWindow().label === 'settings' ? 'settings' : 'main';
  }

  appInfo(): Promise<AppInfo> {
    return commands.appInfo();
  }

  systemAppearance(): Promise<SystemAppearance> {
    return commands.systemAppearance();
  }

  async openFolder(folder: AppFolder): Promise<void> {
    await commands.appOpenFolder(folder);
  }

  quit(): Promise<void> {
    return commands.appQuit();
  }

  getSettings(): Promise<Settings> {
    return commands.settingsGet();
  }

  updateSettings(patch: SettingsPatch): Promise<Settings> {
    return commands.settingsUpdate(patch);
  }

  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten> {
    return listen<Settings>(SETTINGS_CHANGED, (event) => {
      listener(event.payload);
    });
  }

  async openSettingsWindow(): Promise<void> {
    await commands.settingsWindowOpen();
  }

  showWindow(): Promise<void> {
    return getCurrentWindow().show();
  }

  closeWindow(): Promise<void> {
    return getCurrentWindow().close();
  }

  setWindowTitle(title: string): Promise<void> {
    return getCurrentWindow().setTitle(title);
  }

  async toggleFullscreen(): Promise<void> {
    const window = getCurrentWindow();
    await window.setFullscreen(!(await window.isFullscreen()));
  }

  minimizeWindow(): Promise<void> {
    return getCurrentWindow().minimize();
  }

  toggleMaximizeWindow(): Promise<void> {
    return getCurrentWindow().toggleMaximize();
  }

  setMenu(items: MenuItemSpec[], onAction: (id: CommandId) => void): Promise<void> {
    this.menu ??= new TauriMenu(platformFromUserAgent(globalThis.navigator.userAgent));
    return this.menu.set(items, onAction);
  }

  log(level: LogLevel, message: string): void {
    void LOGGERS[level](message).catch(() => undefined);
  }
}
