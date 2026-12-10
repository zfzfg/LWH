import defaultSettings from './default-settings.json';
import type { Settings } from './types';

/**
 * `Settings::default()` from Rust. The JSON file is checked against Rust by the
 * test `frontend_default_settings_match` in `src-tauri/src/storage/settings.rs`.
 */
export const DEFAULT_SETTINGS = defaultSettings as Settings;

/** Value ranges, mirroring the clamping in Rust (used by the mock). */
export const SETTINGS_LIMITS = {
  uiScale: [100, 200],
  editorFontSize: [14, 32],
  sidebarWidth: [180, 320],
  inspectorWidth: [280, 480],
  timelineHeight: [120, 360],
  audioVolume: [0, 100],
  countInBars: [1, 2],
  stageTextScale: [60, 160],
  flowWarnPerSecond: [3, 15],
  recordingOffsetMs: [-2000, 2000],
} as const satisfies Record<string, readonly [number, number]>;

export function clamp(value: number, [min, max]: readonly [number, number]): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}
