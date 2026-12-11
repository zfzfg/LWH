import defaultSettings from './default-settings.json';
import type {
  AiProviderConfig,
  SectionTypeStyle,
  SectionTypes,
  Settings,
  SettingsPatch,
} from './types';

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

/** Frame rates offered for the karaoke video export, mirroring Rust. */
export const VIDEO_EXPORT_FPS_OPTIONS = [24, 25, 30, 50, 60] as const;
export const VIDEO_EXPORT_FPS_DEFAULT = 30;

/** Snaps to the offered frame rates, mirroring Rust `sanitized_video_fps`. */
export function sanitizeVideoExportFps(fps: number): number {
  return (VIDEO_EXPORT_FPS_OPTIONS as readonly number[]).includes(fps)
    ? fps
    : VIDEO_EXPORT_FPS_DEFAULT;
}

/** Trims, caps and clears an empty video-export folder, mirroring Rust `normalized`. */
export function sanitizeVideoExportDir(dir: string | null | undefined): string | null {
  if (!dir) return null;
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  const cleaned = Array.from(dir.trim().replace(/[\u0000-\u001f\u007f-\u009f]/g, ''))
    .slice(0, 1024)
    .join('')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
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

/** Longest custom section-type name, mirroring Rust `SECTION_LABEL_MAX_CHARS` (S15). */
export const SECTION_LABEL_MAX_CHARS = 32;
const ALLOWED_BARS_PER_LINE = [0.5, 1, 2];

/** Mirrors Rust `SectionTypeStyle::sanitized`: clean name, valid bars per line. */
export function sanitizeSectionTypeStyle(
  input: Partial<SectionTypeStyle> | undefined,
): SectionTypeStyle {
  const style: SectionTypeStyle = {
    label: input?.label ?? '',
    color: input?.color ?? null,
    barsPerLine: input?.barsPerLine ?? null,
  };
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  const cleaned = style.label.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
  // Code points, like Rust `chars()` (Rust caps by code point too).
  const label = Array.from(cleaned.split(/\s+/).filter(Boolean).join(' '))
    .slice(0, SECTION_LABEL_MAX_CHARS)
    .join('');
  const bars = style.barsPerLine;
  return {
    label,
    color: style.color,
    barsPerLine: bars !== null && ALLOWED_BARS_PER_LINE.includes(bars) ? bars : null,
  };
}

type SectionTypesInput = { [K in keyof SectionTypes]?: Partial<SectionTypeStyle> };

function sanitizeSectionTypes(types: SectionTypesInput): SectionTypes {
  return {
    intro: sanitizeSectionTypeStyle(types.intro),
    verse: sanitizeSectionTypeStyle(types.verse),
    preChorus: sanitizeSectionTypeStyle(types.preChorus),
    hook: sanitizeSectionTypeStyle(types.hook),
    bridge: sanitizeSectionTypeStyle(types.bridge),
    drop: sanitizeSectionTypeStyle(types.drop),
    outro: sanitizeSectionTypeStyle(types.outro),
  };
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
    videoExportDir:
      patch.videoExportDir !== undefined
        ? sanitizeVideoExportDir(patch.videoExportDir)
        : sanitizeVideoExportDir(settings.videoExportDir),
    videoExportResolution: patch.videoExportResolution ?? settings.videoExportResolution,
    videoExportFps: sanitizeVideoExportFps(patch.videoExportFps ?? settings.videoExportFps),
    tipsEnabled: patch.tipsEnabled ?? settings.tipsEnabled,
    dismissedTips: sanitizeDismissedTips(patch.dismissedTips ?? settings.dismissedTips),
    sectionTypes: sanitizeSectionTypes(patch.sectionTypes ?? settings.sectionTypes),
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
