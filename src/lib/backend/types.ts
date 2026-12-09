import type { AppInfo } from './bindings';

export type { AppInfo, CommandError, Platform } from './bindings';

/** Which implementation serves the backend calls. */
export type BackendKind = 'tauri' | 'mock';

/**
 * The only door from the UI to the native side (plan D04). Features never import
 * `@tauri-apps/*` directly; they call this interface, so the whole UI also runs in a
 * plain browser against {@link MockBackend} (demo mode, component tests, screenshots).
 */
export interface Backend {
  readonly kind: BackendKind;
  /** Version, platform, architecture and portable mode of the running app. */
  appInfo(): Promise<AppInfo>;
}
