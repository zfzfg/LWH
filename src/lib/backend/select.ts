import { isTauri } from '@tauri-apps/api/core';
import { TauriBackend } from './tauri-backend';
import type { Backend } from './types';

/**
 * Picks the real backend inside the Tauri webview and the mock everywhere else.
 * In the browser demo the settings and stage "windows" are the `#/settings` and
 * `#/stage` routes of a second tab.
 *
 * The mock is imported dynamically (plan S14b, B18) so the browser-demo
 * backend and its demo data never land in the production bundle that Tauri
 * ships; in Tauri this function never loads that chunk.
 */
export async function createBackend(inTauri: boolean = isTauri()): Promise<Backend> {
  if (inTauri) return new TauriBackend();
  const { MockBackend } = await import('./mock-backend');
  const hash = globalThis.location.hash;
  const window = hash === '#/settings' ? 'settings' : hash === '#/stage' ? 'stage' : 'main';
  return new MockBackend({ window, persist: true });
}
