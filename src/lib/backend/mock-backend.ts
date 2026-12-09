import { platformFromUserAgent } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import { DEFAULT_SETTINGS, SETTINGS_LIMITS, clamp } from './defaults';
import type {
  AppFolder,
  AppInfo,
  Backend,
  LogLevel,
  Platform,
  Settings,
  SettingsPatch,
  SystemAppearance,
  Unlisten,
  WindowKind,
} from './types';

const STORAGE_KEY = 'lwh.demo.settings';
const CHANNEL_NAME = 'lwh.demo.settings';

export interface MockBackendOptions {
  info?: Partial<AppInfo>;
  settings?: Partial<Settings>;
  window?: WindowKind;
  /** Keep settings in `localStorage` and sync them across tabs (browser demo). */
  persist?: boolean;
}

/** Applies a patch with the same clamping as Rust (`Settings::apply`). */
export function applySettingsPatch(settings: Settings, patch: SettingsPatch): Settings {
  const layout = { ...settings.panelLayout, ...(patch.panelLayout ?? {}) };
  return {
    ...settings,
    uiLanguage: patch.uiLanguage ?? settings.uiLanguage,
    uiScale: clamp(patch.uiScale ?? settings.uiScale, SETTINGS_LIMITS.uiScale),
    checkUpdatesOnStart: patch.checkUpdatesOnStart ?? settings.checkUpdatesOnStart,
    editorFontSize: clamp(
      patch.editorFontSize ?? settings.editorFontSize,
      SETTINGS_LIMITS.editorFontSize,
    ),
    settingsPane: patch.settingsPane ?? settings.settingsPane,
    panelLayout: {
      ...layout,
      sidebarWidth: clamp(layout.sidebarWidth, SETTINGS_LIMITS.sidebarWidth),
      inspectorWidth: clamp(layout.inspectorWidth, SETTINGS_LIMITS.inspectorWidth),
      timelineHeight: clamp(layout.timelineHeight, SETTINGS_LIMITS.timelineHeight),
    },
  };
}

function loadStored(): Partial<Settings> {
  try {
    const text = globalThis.localStorage.getItem(STORAGE_KEY);
    return text ? (JSON.parse(text) as Partial<Settings>) : {};
  } catch {
    return {};
  }
}

/**
 * In-browser stand-in for the native side: deterministic demo data, no I/O.
 * Used by `pnpm dev` in a normal browser and by component tests. The settings
 * window opens as a second tab (`#/settings`); both tabs stay in sync through a
 * `BroadcastChannel`, like the windows of the desktop app through Rust events.
 */
export class MockBackend implements Backend {
  readonly kind = 'mock' as const;
  readonly window: WindowKind;
  private readonly info: AppInfo;
  private settings: Settings;
  private readonly listeners = new Set<(settings: Settings) => void>();
  private readonly channel: BroadcastChannel | null;
  private readonly persist: boolean;
  /** Last menu passed to {@link setMenu} (tests and debugging). */
  menu: MenuItemSpec[] = [];
  /** Action callback of the last menu (lets tests "click" menu items). */
  menuAction: ((id: CommandId) => void) | null = null;
  /** Calls to side-effect methods, for tests. */
  readonly calls: string[] = [];

  constructor(options: MockBackendOptions = {}) {
    const platform: Platform = platformFromUserAgent(globalThis.navigator.userAgent);
    this.info = {
      version: import.meta.env.LWH_VERSION,
      platform,
      arch: 'demo',
      portable: false,
      paths: {
        config: '(demo)/config',
        data: '(demo)/user',
        cache: '(demo)/cache',
        logs: '(demo)/logs',
        recovery: '(demo)/recovery',
      },
      ...options.info,
    };
    this.window = options.window ?? 'main';
    this.persist = options.persist ?? false;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(this.persist ? loadStored() : {}),
      ...options.settings,
    };
    this.channel =
      this.persist && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(CHANNEL_NAME)
        : null;
    this.channel?.addEventListener('message', (event: MessageEvent<Settings>) => {
      this.settings = event.data;
      this.emit();
    });
  }

  private emit() {
    for (const listener of this.listeners) listener({ ...this.settings });
  }

  appInfo(): Promise<AppInfo> {
    return Promise.resolve({ ...this.info, paths: { ...this.info.paths } });
  }

  systemAppearance(): Promise<SystemAppearance> {
    return Promise.resolve({ reduceTransparency: null });
  }

  openFolder(folder: AppFolder): Promise<void> {
    this.calls.push(`openFolder:${folder}`);
    return Promise.resolve();
  }

  quit(): Promise<void> {
    this.calls.push('quit');
    return Promise.resolve();
  }

  getSettings(): Promise<Settings> {
    return Promise.resolve({ ...this.settings });
  }

  updateSettings(patch: SettingsPatch): Promise<Settings> {
    this.settings = applySettingsPatch(this.settings, patch);
    if (this.persist) {
      try {
        globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
      } catch {
        // Private mode or quota: the demo keeps working in memory.
      }
      this.channel?.postMessage(this.settings);
    }
    this.emit();
    return Promise.resolve({ ...this.settings });
  }

  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten> {
    this.listeners.add(listener);
    return Promise.resolve(() => {
      this.listeners.delete(listener);
    });
  }

  openSettingsWindow(): Promise<void> {
    this.calls.push('openSettingsWindow');
    if (this.persist) {
      const url = `${globalThis.location.pathname}${globalThis.location.search}#/settings`;
      globalThis.open(url, 'lwh-settings', 'width=640,height=480');
    }
    return Promise.resolve();
  }

  showWindow(): Promise<void> {
    return Promise.resolve();
  }

  closeWindow(): Promise<void> {
    this.calls.push('closeWindow');
    if (this.persist) globalThis.close();
    return Promise.resolve();
  }

  setWindowTitle(title: string): Promise<void> {
    document.title = title;
    return Promise.resolve();
  }

  async toggleFullscreen(): Promise<void> {
    this.calls.push('toggleFullscreen');
    if (!this.persist) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }

  minimizeWindow(): Promise<void> {
    this.calls.push('minimizeWindow');
    return Promise.resolve();
  }

  toggleMaximizeWindow(): Promise<void> {
    this.calls.push('toggleMaximizeWindow');
    return Promise.resolve();
  }

  setMenu(items: MenuItemSpec[], onAction: (id: CommandId) => void): Promise<void> {
    this.menu = items;
    this.menuAction = onAction;
    return Promise.resolve();
  }

  log(level: LogLevel, message: string): void {
    if (this.persist) console[level](`[lwh] ${message}`);
  }
}
