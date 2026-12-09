import { isTauri } from '@tauri-apps/api/core';
import { MockBackend } from './mock-backend';
import { TauriBackend } from './tauri-backend';
import type { Backend } from './types';

/**
 * Picks the real backend inside the Tauri webview and the mock everywhere else.
 * In the browser demo the settings and stage "windows" are the `#/settings` and
 * `#/stage` routes of a second tab.
 */
export function createBackend(inTauri: boolean = isTauri()): Backend {
  if (inTauri) return new TauriBackend();
  const hash = globalThis.location.hash;
  const window = hash === '#/settings' ? 'settings' : hash === '#/stage' ? 'stage' : 'main';
  return new MockBackend({ window, persist: true });
}
