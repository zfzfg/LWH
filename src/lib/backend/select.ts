import { isTauri } from '@tauri-apps/api/core';
import { MockBackend } from './mock-backend';
import { TauriBackend } from './tauri-backend';
import type { Backend } from './types';

/** Picks the real backend inside the Tauri webview and the mock everywhere else. */
export function createBackend(inTauri: boolean = isTauri()): Backend {
  return inTauri ? new TauriBackend() : new MockBackend();
}
