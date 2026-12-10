import defaultSettings from './default-settings.json';
import type { AiProviderConfig, Settings, SettingsPatch } from './types';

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

/** Dismissed-tip limits, mirroring Rust `sanitize_dismissed_tips` (S14e2). */
export const DISMISSED_TIP_MAX_CHARS = 48;
export const DISMISSED_TIPS_MAX = 64;

/** Trims, caps, deduplicates (in order) and bounds a dismissed-tip list. */
export function sanitizeDismissedTips(tips: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tips) {
    const tip = raw.trim().slice(0, DISMISSED_TIP_MAX_CHARS);
    if (tip === '' || out.includes(tip)) continue;
    out.push(tip);
    if (out.length >= DISMISSED_TIPS_MAX) break;
  }
  return out;
}

/**
 * Applies a patch with the same clamping as Rust (`Settings::apply`).
 * Lives here (not in the mock, plan S14b/B18) so the production settings
 * store can use it without pulling the browser-demo backend into the bundle.
 */
export function applySettingsPatch(settings: Settings, patch: SettingsPatch): Settings {
  const layout = { ...settings.panelLayout, ...(patch.panelLayout ?? {}) };
  const aiProviders = (patch.aiProviders ?? settings.aiProviders).map((provider) => {
    const full = provider as AiProviderConfig;
    const temperature: unknown = full.temperature;
    return {
      ...full,
      temperature:
        typeof temperature === 'number' && Number.isFinite(temperature)
          ? Math.min(2, Math.max(0, temperature))
          : 0.7,
    };
  });
  const wantedDefault =
    patch.aiDefaultProviderId !== undefined
      ? patch.aiDefaultProviderId
      : settings.aiDefaultProviderId;
  const aiDefaultProviderId =
    wantedDefault && aiProviders.some((provider) => provider.id === wantedDefault)
      ? wantedDefault
      : (aiProviders[0]?.id ?? null);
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
    audioOutputDevice:
      patch.audioOutputDevice !== undefined ? patch.audioOutputDevice : settings.audioOutputDevice,
    audioInputDevice:
      patch.audioInputDevice !== undefined ? patch.audioInputDevice : settings.audioInputDevice,
    recordingOffsetMs: clamp(
      patch.recordingOffsetMs ?? settings.recordingOffsetMs,
      SETTINGS_LIMITS.recordingOffsetMs,
    ),
    audioVolume: clamp(patch.audioVolume ?? settings.audioVolume, SETTINGS_LIMITS.audioVolume),
    countInEnabled: patch.countInEnabled ?? settings.countInEnabled,
    countInBars: clamp(patch.countInBars ?? settings.countInBars, SETTINGS_LIMITS.countInBars),
    stageTextScale: clamp(
      patch.stageTextScale ?? settings.stageTextScale,
      SETTINGS_LIMITS.stageTextScale,
    ),
    countAdlibs: patch.countAdlibs ?? settings.countAdlibs,
    rhymeMode: patch.rhymeMode ?? settings.rhymeMode,
    aiEnabled: patch.aiEnabled ?? settings.aiEnabled,
    aiProviders,
    aiDefaultProviderId,
    aiPortableKeys: patch.aiPortableKeys ?? settings.aiPortableKeys,
    mlAnalysisEnabled: patch.mlAnalysisEnabled ?? settings.mlAnalysisEnabled,
    mlModelVariant: patch.mlModelVariant ?? settings.mlModelVariant,
    tipsEnabled: patch.tipsEnabled ?? settings.tipsEnabled,
    dismissedTips: sanitizeDismissedTips(patch.dismissedTips ?? settings.dismissedTips),
    flowWarnPerSecond: clamp(
      patch.flowWarnPerSecond ?? settings.flowWarnPerSecond,
      SETTINGS_LIMITS.flowWarnPerSecond,
    ),
    panelLayout: {
      ...layout,
      sidebarWidth: clamp(layout.sidebarWidth, SETTINGS_LIMITS.sidebarWidth),
      inspectorWidth: clamp(layout.inspectorWidth, SETTINGS_LIMITS.inspectorWidth),
      timelineHeight: clamp(layout.timelineHeight, SETTINGS_LIMITS.timelineHeight),
    },
  };
}
