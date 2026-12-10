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
  // `?demo=worst` / `?worst=1` (S14e): worst-case names for text-fit checks.
  const search = new URLSearchParams(globalThis.location.search);
  if (search.get('demo') === 'worst' || search.has('worst')) {
    const worst = await import('@/lib/demo/worst-case');
    return new MockBackend({
      window,
      persist: true,
      recents: worst.WORST_CASE_RECENTS,
      audioDevices: worst.WORST_CASE_OUTPUT_DEVICES,
      recordingDevices: worst.WORST_CASE_INPUT_DEVICES,
      settings: {
        aiEnabled: true,
        aiProviders: [worst.WORST_CASE_AI_PROVIDER],
        aiDefaultProviderId: worst.WORST_CASE_AI_PROVIDER.id,
      },
      aiKeys: { [worst.WORST_CASE_AI_PROVIDER.id]: 'demo-key' },
      takeFiles: worst.WORST_CASE_TAKE_FILES,
      pickedAudioFile: worst.WORST_CASE_AUDIO_PATH,
      // Import stalls at each stage so the progress view can be inspected.
      importStepMs: 60_000,
      ...demoUpdateOptions(search),
    });
  }
  return new MockBackend({ window, persist: true, ...demoUpdateOptions(search) });
}

/**
 * `?update=available|none|error|notConfigured` and `&portable=1` (S15):
 * simulated update states for the banner, changelog and settings demo.
 */
function demoUpdateOptions(search: URLSearchParams): {
  update?: 'available' | 'none' | 'error' | 'notConfigured';
  info?: { portable: boolean };
} {
  const mode = search.get('update');
  const update =
    mode === 'available' || mode === 'none' || mode === 'error' || mode === 'notConfigured'
      ? mode
      : undefined;
  return {
    ...(update ? { update } : {}),
    ...(search.has('portable') ? { info: { portable: true } } : {}),
  };
}
