import { create } from 'zustand';
import { DEFAULT_SETTINGS, applySettingsPatch } from '@/lib/backend/defaults';
import type { Backend, Settings, SettingsPatch, Unlisten } from '@/lib/backend';
import { setSectionTypes } from '@/lib/structure/section-types';

interface SettingsState {
  settings: Settings;
}

/** Settings of this window, kept in sync with Rust (plan D19). */
export const useSettingsStore = create<SettingsState>(() => ({ settings: DEFAULT_SETTINGS }));

// Non-React helpers (default section names, colours) follow the section-type
// adjustments of this window (S15).
setSectionTypes(DEFAULT_SETTINGS.sectionTypes);
useSettingsStore.subscribe((state) => {
  setSectionTypes(state.settings.sectionTypes);
});

let bound: Backend | null = null;

/**
 * Connects the store to a backend: takes `initial`, then follows
 * `settings://changed` (changes from any window). Returns the unsubscribe function.
 */
export async function bindSettings(backend: Backend, initial: Settings): Promise<Unlisten> {
  bound = backend;
  useSettingsStore.setState({ settings: initial });
  return backend.onSettingsChanged((settings) => {
    useSettingsStore.setState({ settings });
  });
}

/**
 * Changes settings: applied optimistically (instant UI), persisted by the
 * backend, then replaced with the backend's normalized result.
 */
export async function updateSettings(patch: SettingsPatch): Promise<void> {
  useSettingsStore.setState((s) => ({ settings: applySettingsPatch(s.settings, patch) }));
  if (!bound) return;
  const settings = await bound.updateSettings(patch);
  useSettingsStore.setState({ settings });
}

/** Selects one value from the settings. */
export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  return useSettingsStore((s) => s.settings[key]);
}
