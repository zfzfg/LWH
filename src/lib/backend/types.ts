import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import type {
  AppInfo,
  AppFolder,
  PanelLayout_Serialize,
  Settings_Serialize,
  SettingsPatch_Deserialize,
  SystemAppearance_Serialize,
} from './bindings';

export type {
  AppFolder,
  AppInfo,
  AppPathsInfo,
  CommandError,
  InspectorTab,
  Platform,
  SettingsPane,
  UiLanguageSetting,
} from './bindings';

/** Settings as the backend delivers them. */
export type Settings = Settings_Serialize;
/** Partial settings update; omitted fields stay unchanged. */
export type SettingsPatch = SettingsPatch_Deserialize;
export type PanelLayout = PanelLayout_Serialize;
export type SystemAppearance = SystemAppearance_Serialize;

/** Which implementation serves the backend calls. */
export type BackendKind = 'tauri' | 'mock';

/** Which window this webview renders. */
export type WindowKind = 'main' | 'settings';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Removes a listener. */
export type Unlisten = () => void;

/**
 * The only door from the UI to the native side (plan D04). Features never import
 * `@tauri-apps/*` directly; they call this interface, so the whole UI also runs in a
 * plain browser against {@link MockBackend} (demo mode, component tests, screenshots).
 */
export interface Backend {
  readonly kind: BackendKind;
  /** The window this frontend instance belongs to. */
  readonly window: WindowKind;

  /** Version, platform, architecture, portable mode and paths of the running app. */
  appInfo(): Promise<AppInfo>;
  /** Accessibility preferences the webview cannot query itself (macOS). */
  systemAppearance(): Promise<SystemAppearance>;
  /** Opens an app folder (data, logs) in the file manager. */
  openFolder(folder: AppFolder): Promise<void>;
  /** Quits the app. */
  quit(): Promise<void>;

  getSettings(): Promise<Settings>;
  /** Applies a partial update; all windows receive the result via `onSettingsChanged`. */
  updateSettings(patch: SettingsPatch): Promise<Settings>;
  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten>;
  /** Opens (or focuses) the settings window. */
  openSettingsWindow(): Promise<void>;

  /** Shows the current window (windows start hidden until the first paint). */
  showWindow(): Promise<void>;
  closeWindow(): Promise<void>;
  setWindowTitle(title: string): Promise<void>;
  toggleFullscreen(): Promise<void>;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<void>;

  /**
   * Installs or updates the native menu of the main window. Repeated calls with
   * the same structure only patch changed labels and enabled states.
   */
  setMenu(items: MenuItemSpec[], onAction: (id: CommandId) => void): Promise<void>;

  /** Writes to the app log (native log file in the desktop app, console in the browser). */
  log(level: LogLevel, message: string): void;
}
