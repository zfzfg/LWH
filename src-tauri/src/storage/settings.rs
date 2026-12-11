//! App settings (plan D19): one `settings.json` in the config directory, owned by
//! Rust. Windows read it via `settings_get`, change it via `settings_update` and
//! learn about changes through the `settings://changed` event.
//!
//! Reading is lenient (missing fields get defaults, unknown fields are ignored,
//! values are clamped), writing is atomic. Later steps add fields here.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Deserializer, Serialize};
use specta::Type;

use lwh_core::analysis::MlModelVariant;

use crate::ai::{AiProviderConfig, DEFAULT_TEMPERATURE, TEMPERATURE_RANGE};

/// Current schema version of `settings.json`.
pub const SETTINGS_SCHEMA_VERSION: u32 = 1;

/// Name of the event emitted to all windows after the settings changed.
pub const SETTINGS_CHANGED_EVENT: &str = "settings://changed";

/// Allowed range of the interface scale in percent (webview zoom, plan §3.9).
pub const UI_SCALE_RANGE: (u32, u32) = (100, 200);
/// Allowed range of the lyrics font size in px.
pub const EDITOR_FONT_SIZE_RANGE: (u32, u32) = (14, 32);
/// Allowed sidebar widths in px (plan §3.3).
pub const SIDEBAR_WIDTH_RANGE: (u32, u32) = (180, 320);
/// Allowed inspector widths in px (plan §3.3).
pub const INSPECTOR_WIDTH_RANGE: (u32, u32) = (280, 480);
/// Allowed timeline heights in px (plan §3.3).
pub const TIMELINE_HEIGHT_RANGE: (u32, u32) = (120, 360);
/// Allowed relative audio playback volume in percent (plan S04).
pub const AUDIO_VOLUME_RANGE: (u32, u32) = (0, 100);
/// Allowed count-in lengths in bars (plan S08: 1 or 2).
pub const COUNT_IN_BARS_RANGE: (u32, u32) = (1, 2);
/// Allowed stage text scale in percent (S08).
pub const STAGE_TEXT_SCALE_RANGE: (u32, u32) = (60, 160);
/// Allowed „barely rappable“ flow warning threshold in syllables/second (S11).
pub const FLOW_WARN_PER_SECOND_RANGE: (u32, u32) = (3, 15);
/// Allowed manual recording compensation in milliseconds (S13).
pub const RECORDING_OFFSET_MS_RANGE: (i32, i32) = (-2_000, 2_000);
/// Maximum length of one dismissed-tip id in characters (S14e2).
pub const DISMISSED_TIP_MAX_CHARS: usize = 48;
/// Maximum number of remembered dismissed tips (S14e2).
pub const DISMISSED_TIPS_MAX: usize = 64;
/// Maximum length of a custom section-type name in characters (S15).
pub const SECTION_LABEL_MAX_CHARS: usize = 32;
/// Frame rates offered for the karaoke video export.
pub const VIDEO_EXPORT_FPS_OPTIONS: [u32; 5] = [24, 25, 30, 50, 60];
/// Default frame rate of the karaoke video export.
pub const VIDEO_EXPORT_FPS_DEFAULT: u32 = 30;
/// Maximum length of the default karaoke video export folder path.
pub const VIDEO_EXPORT_DIR_MAX_CHARS: usize = 1024;

/// Resolution of the karaoke video export (16:9 ladder).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum VideoExportResolution {
    /// 640 × 360.
    P360,
    /// 854 × 480.
    P480,
    /// 1280 × 720 (default: small, sharp enough for lyrics).
    #[default]
    P720,
    /// 1920 × 1080.
    P1080,
}

impl VideoExportResolution {
    /// Frame size in pixels.
    pub fn dimensions(self) -> (u32, u32) {
        match self {
            Self::P360 => (640, 360),
            Self::P480 => (854, 480),
            Self::P720 => (1280, 720),
            Self::P1080 => (1920, 1080),
        }
    }
}

/// Snaps `fps` to the offered frame rates (unknown values become the default).
fn sanitized_video_fps(fps: u32) -> u32 {
    if VIDEO_EXPORT_FPS_OPTIONS.contains(&fps) {
        fps
    } else {
        VIDEO_EXPORT_FPS_DEFAULT
    }
}

/// UI language preference.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum UiLanguageSetting {
    /// Follow the operating system (fallback English).
    #[default]
    System,
    /// German.
    De,
    /// English.
    En,
}

/// Tabs of the inspector panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum InspectorTab {
    /// Karaoke preview (S08).
    #[default]
    Preview,
    /// Rhymes and synonyms (S11).
    Rhymes,
    /// AI assistant (S12).
    Ai,
    /// Scratch takes (S13).
    Takes,
}

/// Rhyme highlighting mode of the editor (S11).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum RhymeMode {
    /// No highlighting.
    Off,
    /// End rhymes only (default).
    #[default]
    End,
    /// End and internal rhymes.
    All,
    /// Vowel groups and stress instead of rhyme groups.
    Vowels,
}

/// Panes of the settings window; the last used one is restored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SettingsPane {
    /// Language, interface size, folders.
    #[default]
    General,
    /// Lyrics editor.
    Editor,
    /// Audio output (S04).
    Audio,
    /// AI providers (S12).
    Ai,
    /// Update checks (S15).
    Updates,
}

/// Colour of a section type (S15). Names a palette entry backed by design
/// tokens (`--lwh-section-*`, plan §3.4) – never a raw colour value.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum SectionColor {
    /// Warm grey (default intro).
    Sand,
    /// Cyan (default verse).
    Sky,
    /// Green (default pre-chorus).
    Lime,
    /// Gold (default hook).
    Amber,
    /// Pink (default bridge).
    Rose,
    /// Red (default drop).
    Coral,
    /// Grey-green (default outro).
    Sage,
    /// Purple (extra).
    Violet,
    /// Blue-green (extra).
    Teal,
}

/// User adjustments of one section type (S15): display name, colour and the
/// default bars per line of new sections. Empty/`None` = built-in default.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct SectionTypeStyle {
    /// Custom name (≤ 32 characters); empty = translated default name.
    pub label: String,
    /// Custom colour; `None` = the type's default colour. Unknown values
    /// (newer LWH) fall back to `None` instead of discarding the file.
    #[serde(deserialize_with = "deserialize_lenient_option")]
    #[specta(type = Option<SectionColor>)]
    pub color: Option<SectionColor>,
    /// Bars per line for new sections of this type (0.5, 1 or 2); `None` = 1.
    pub bars_per_line: Option<f64>,
}

impl SectionTypeStyle {
    fn sanitized(&self) -> Self {
        // Control characters out, whitespace runs collapsed, length capped.
        let cleaned: String = self.label.chars().filter(|c| !c.is_control()).collect();
        let label: String = cleaned
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(SECTION_LABEL_MAX_CHARS)
            .collect();
        let bars_per_line = self.bars_per_line.filter(|v| {
            [0.5, 1.0, 2.0]
                .iter()
                .any(|allowed| (v - allowed).abs() < 1e-9)
        });
        Self {
            label: label.trim_end().to_owned(),
            color: self.color,
            bars_per_line,
        }
    }
}

/// Per-type section adjustments (S15). Projects keep storing only the kind
/// (`.lwh` format unchanged); names/colours are an app preference.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct SectionTypes {
    /// Intro.
    pub intro: SectionTypeStyle,
    /// Verse.
    pub verse: SectionTypeStyle,
    /// Pre-chorus.
    pub pre_chorus: SectionTypeStyle,
    /// Hook / chorus.
    pub hook: SectionTypeStyle,
    /// Bridge.
    pub bridge: SectionTypeStyle,
    /// Drop.
    pub drop: SectionTypeStyle,
    /// Outro.
    pub outro: SectionTypeStyle,
}

impl SectionTypes {
    fn sanitized(&self) -> Self {
        Self {
            intro: self.intro.sanitized(),
            verse: self.verse.sanitized(),
            pre_chorus: self.pre_chorus.sanitized(),
            hook: self.hook.sanitized(),
            bridge: self.bridge.sanitized(),
            drop: self.drop.sanitized(),
            outro: self.outro.sanitized(),
        }
    }
}

/// Sizes and visibility of the main window panels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct PanelLayout {
    /// Structure sidebar shown (wide windows; compact windows collapse it).
    pub sidebar_visible: bool,
    /// Sidebar width in px.
    pub sidebar_width: u32,
    /// Inspector shown.
    pub inspector_visible: bool,
    /// Inspector width in px.
    pub inspector_width: u32,
    /// Selected inspector tab.
    pub inspector_tab: InspectorTab,
    /// Timeline height in px.
    pub timeline_height: u32,
}

impl Default for PanelLayout {
    fn default() -> Self {
        Self {
            sidebar_visible: true,
            sidebar_width: 220,
            inspector_visible: true,
            inspector_width: 320,
            inspector_tab: InspectorTab::default(),
            timeline_height: 168,
        }
    }
}

impl PanelLayout {
    fn clamped(self) -> Self {
        Self {
            sidebar_width: clamp_u32(self.sidebar_width, SIDEBAR_WIDTH_RANGE),
            inspector_width: clamp_u32(self.inspector_width, INSPECTOR_WIDTH_RANGE),
            timeline_height: clamp_u32(self.timeline_height, TIMELINE_HEIGHT_RANGE),
            ..self
        }
    }
}

/// Position and size of the main window in logical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    /// Left edge of the outer window.
    pub x: f64,
    /// Top edge of the outer window.
    pub y: f64,
    /// Outer width (including the frame and, on Windows, the menu bar).
    pub width: f64,
    /// Outer height (including the frame and, on Windows, the menu bar).
    pub height: f64,
    /// Whether the window was maximized.
    pub maximized: bool,
}

/// All persisted settings.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Schema version of the file.
    pub schema_version: u32,
    /// UI language.
    pub ui_language: UiLanguageSetting,
    /// Interface scale in percent, 100–200 (webview zoom).
    pub ui_scale: u32,
    /// Check for updates when the app starts (used from S15).
    pub check_updates_on_start: bool,
    /// Lyrics font size in px, 14–32.
    pub editor_font_size: u32,
    /// Main window panels.
    pub panel_layout: PanelLayout,
    /// Last used settings pane.
    pub settings_pane: SettingsPane,
    /// Preferred audio output device ID (`None` = system default, S03).
    pub audio_output_device: Option<String>,
    /// Preferred audio input device ID (`None` = system default, S13).
    pub audio_input_device: Option<String>,
    /// Manual recording compensation in milliseconds (S13, −2000..2000).
    pub recording_offset_ms: i32,
    /// Relative playback volume in percent, 0–100 (S04).
    pub audio_volume: u32,
    /// Count in before playback starts (transport toggle, S08).
    pub count_in_enabled: bool,
    /// Count-in length in bars, 1–2 (S08).
    pub count_in_bars: u32,
    /// Text size of the stage window in percent, 60–160 (S08).
    pub stage_text_scale: u32,
    /// Count ad-libs in parentheses in syllable totals and flow (S10).
    pub count_adlibs: bool,
    /// Rhyme highlighting mode (S11).
    pub rhyme_mode: RhymeMode,
    /// Flow warning above this many syllables per second (S11, 3–15).
    pub flow_warn_per_second: u32,
    /// AI assistant master switch (S12; off by default).
    pub ai_enabled: bool,
    /// Configured AI providers (S12; keys never stored here, see `ai::keys`).
    pub ai_providers: Vec<AiProviderConfig>,
    /// Default provider for the AI tab (`None` = first provider, S12).
    pub ai_default_provider_id: Option<String>,
    /// Store API keys in a plain file instead of the OS keyring (S12 opt-in).
    pub ai_portable_keys: bool,
    /// Precise grid analysis with a downloaded Beat This! model (S14; off by
    /// default, only effective in builds with the `ml` feature).
    pub ml_analysis_enabled: bool,
    /// Installed model variant used for the precise analysis (S14). An
    /// unknown variant (newer LWH) falls back to the default instead of
    /// discarding the whole file.
    #[serde(deserialize_with = "deserialize_lenient_variant")]
    #[specta(type = MlModelVariant)]
    pub ml_model_variant: MlModelVariant,
    /// Show onboarding tips (welcome hints and first-use tips, S14e2).
    pub tips_enabled: bool,
    /// Contextual tips the user dismissed; each shows once until reset.
    pub dismissed_tips: Vec<String>,
    /// Name, colour and line length per section type (S15). Unreadable
    /// values fall back to the defaults instead of discarding the file.
    #[serde(deserialize_with = "deserialize_lenient_default")]
    #[specta(type = SectionTypes)]
    pub section_types: SectionTypes,
    /// Default folder for karaoke video exports (`None` = beside the project file).
    #[serde(default, deserialize_with = "deserialize_lenient_option")]
    #[specta(type = Option<String>)]
    pub video_export_dir: Option<String>,
    /// Resolution of the karaoke video export (720p default).
    #[serde(deserialize_with = "deserialize_lenient_variant")]
    #[specta(type = VideoExportResolution)]
    pub video_export_resolution: VideoExportResolution,
    /// Frame rate of the karaoke video export (30 fps default).
    pub video_export_fps: u32,
    /// Main window bounds; managed by Rust only (not part of the IPC type).
    #[specta(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window_state: Option<WindowState>,
    /// Stage window bounds (second screen in the booth, B21); Rust only.
    #[specta(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stage_window_state: Option<WindowState>,
    /// Settings window bounds; managed by Rust only, like the windows above.
    #[specta(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings_window_state: Option<WindowState>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            ui_language: UiLanguageSetting::default(),
            ui_scale: 100,
            check_updates_on_start: true,
            editor_font_size: 17,
            panel_layout: PanelLayout::default(),
            settings_pane: SettingsPane::default(),
            audio_output_device: None,
            audio_input_device: None,
            recording_offset_ms: 0,
            audio_volume: 100,
            count_in_enabled: false,
            count_in_bars: 1,
            stage_text_scale: 100,
            count_adlibs: true,
            rhyme_mode: RhymeMode::default(),
            flow_warn_per_second: 7,
            ai_enabled: false,
            ai_providers: Vec::new(),
            ai_default_provider_id: None,
            ai_portable_keys: false,
            ml_analysis_enabled: false,
            ml_model_variant: MlModelVariant::Small0,
            tips_enabled: true,
            dismissed_tips: Vec::new(),
            section_types: SectionTypes::default(),
            video_export_dir: None,
            video_export_resolution: VideoExportResolution::default(),
            video_export_fps: VIDEO_EXPORT_FPS_DEFAULT,
            window_state: None,
            stage_window_state: None,
            settings_window_state: None,
        }
    }
}

/// A partial update from the frontend; `None` fields stay unchanged.
#[derive(Debug, Clone, Default, PartialEq, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct SettingsPatch {
    /// New UI language.
    #[specta(optional)]
    pub ui_language: Option<UiLanguageSetting>,
    /// New interface scale in percent (clamped to 100–200).
    #[specta(optional)]
    pub ui_scale: Option<u32>,
    /// New update-check preference.
    #[specta(optional)]
    pub check_updates_on_start: Option<bool>,
    /// New lyrics font size (clamped to 14–32).
    #[specta(optional)]
    pub editor_font_size: Option<u32>,
    /// New panel layout (sizes clamped).
    #[specta(optional)]
    pub panel_layout: Option<PanelLayout>,
    /// New last used settings pane.
    #[specta(optional)]
    pub settings_pane: Option<SettingsPane>,
    /// New preferred audio output device (`null` = system default).
    #[specta(optional, type = Option<String>)]
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub audio_output_device: Option<Option<String>>,
    /// New preferred audio input device (`null` = system default, S13).
    #[specta(optional, type = Option<String>)]
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub audio_input_device: Option<Option<String>>,
    /// New manual recording compensation in ms (clamped to −2000..2000, S13).
    #[specta(optional)]
    pub recording_offset_ms: Option<i32>,
    /// New relative playback volume in percent (clamped to 0–100).
    #[specta(optional)]
    pub audio_volume: Option<u32>,
    /// Count-in on/off.
    #[specta(optional)]
    pub count_in_enabled: Option<bool>,
    /// New count-in length in bars (clamped to 1–2).
    #[specta(optional)]
    pub count_in_bars: Option<u32>,
    /// New stage text scale in percent (clamped to 60–160).
    #[specta(optional)]
    pub stage_text_scale: Option<u32>,
    /// Count ad-libs on/off.
    #[specta(optional)]
    pub count_adlibs: Option<bool>,
    /// Rhyme highlighting mode (S11).
    #[specta(optional)]
    pub rhyme_mode: Option<RhymeMode>,
    /// Flow warning threshold in syllables per second (clamped to 3–15).
    #[specta(optional)]
    pub flow_warn_per_second: Option<u32>,
    /// AI assistant on/off (S12).
    #[specta(optional)]
    pub ai_enabled: Option<bool>,
    /// Replaces the whole provider list (S12; sanitized in `normalized`).
    #[specta(optional)]
    pub ai_providers: Option<Vec<AiProviderConfig>>,
    /// New default provider (`null` = first provider).
    #[specta(optional, type = Option<String>)]
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub ai_default_provider_id: Option<Option<String>>,
    /// Plain-file key storage on/off (S12 opt-in).
    #[specta(optional)]
    pub ai_portable_keys: Option<bool>,
    /// Precise (ML) analysis on/off (S14).
    #[specta(optional)]
    pub ml_analysis_enabled: Option<bool>,
    /// Model variant for the precise analysis (S14).
    #[specta(optional)]
    pub ml_model_variant: Option<MlModelVariant>,
    /// Show onboarding tips on/off (S14e2).
    #[specta(optional)]
    pub tips_enabled: Option<bool>,
    /// Replaces the dismissed-tips list (S14e2; sanitized in `normalized`).
    #[specta(optional)]
    pub dismissed_tips: Option<Vec<String>>,
    /// Replaces all section-type adjustments (S15; sanitized in `normalized`).
    #[specta(optional)]
    pub section_types: Option<SectionTypes>,
    /// New default folder for karaoke video exports (`null` = beside the project file).
    #[specta(optional, type = Option<String>)]
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub video_export_dir: Option<Option<String>>,
    /// New karaoke video resolution.
    #[specta(optional)]
    pub video_export_resolution: Option<VideoExportResolution>,
    /// New karaoke video frame rate (snapped to the offered rates in `normalized`).
    #[specta(optional)]
    pub video_export_fps: Option<u32>,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

fn deserialize_lenient_variant<'de, T, D>(deserializer: D) -> Result<T, D::Error>
where
    T: serde::de::DeserializeOwned + Default,
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

fn deserialize_lenient_option<'de, T, D>(deserializer: D) -> Result<Option<T>, D::Error>
where
    T: serde::de::DeserializeOwned,
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).ok())
}

fn deserialize_lenient_default<'de, T, D>(deserializer: D) -> Result<T, D::Error>
where
    T: serde::de::DeserializeOwned + Default,
    D: Deserializer<'de>,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

fn clamp_u32(value: u32, (min, max): (u32, u32)) -> u32 {
    value.clamp(min, max)
}

/// Provider sanitizing (S12): trimmed, length-capped, deduplicated by id,
/// at most 20 entries; temperatures clamped into range.
fn sanitize_providers(providers: &[AiProviderConfig]) -> Vec<AiProviderConfig> {
    fn capped(text: &str, max_chars: usize) -> String {
        text.trim().chars().take(max_chars).collect()
    }
    let mut out: Vec<AiProviderConfig> = Vec::new();
    for provider in providers {
        let id = capped(&provider.id, 80);
        if id.is_empty() || out.iter().any(|p| p.id == id) {
            continue;
        }
        let temperature = if provider.temperature.is_finite() {
            provider
                .temperature
                .clamp(TEMPERATURE_RANGE.0, TEMPERATURE_RANGE.1)
        } else {
            DEFAULT_TEMPERATURE
        };
        out.push(AiProviderConfig {
            id,
            kind: provider.kind,
            name: capped(&provider.name, 80),
            base_url: capped(&provider.base_url, 300),
            model: capped(&provider.model, 120),
            temperature,
        });
        if out.len() >= 20 {
            break;
        }
    }
    out
}

/// Dismissed-tip ids (S14e2): trimmed, length-capped, deduplicated in order,
/// at most `DISMISSED_TIPS_MAX` entries; unknown ids stay inert.
fn sanitize_dismissed_tips(tips: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for tip in tips {
        let tip: String = tip.trim().chars().take(DISMISSED_TIP_MAX_CHARS).collect();
        if tip.is_empty() || out.contains(&tip) {
            continue;
        }
        out.push(tip);
        if out.len() >= DISMISSED_TIPS_MAX {
            break;
        }
    }
    out
}

fn valid_window_state(w: &WindowState) -> bool {
    [w.x, w.y, w.width, w.height].iter().all(|v| v.is_finite()) && w.width > 0.0 && w.height > 0.0
}

impl Settings {
    /// Brings every value into its valid range.
    pub fn normalized(self) -> Self {
        let Self {
            ai_providers,
            ai_default_provider_id,
            ..
        } = &self;
        let providers = sanitize_providers(ai_providers);
        let default_provider_id = ai_default_provider_id
            .as_deref()
            .map(str::trim)
            .filter(|id| providers.iter().any(|p| p.id == *id))
            .map(ToOwned::to_owned)
            .or_else(|| providers.first().map(|p| p.id.clone()));
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            ui_scale: clamp_u32(self.ui_scale, UI_SCALE_RANGE),
            editor_font_size: clamp_u32(self.editor_font_size, EDITOR_FONT_SIZE_RANGE),
            audio_volume: clamp_u32(self.audio_volume, AUDIO_VOLUME_RANGE),
            count_in_bars: clamp_u32(self.count_in_bars, COUNT_IN_BARS_RANGE),
            stage_text_scale: clamp_u32(self.stage_text_scale, STAGE_TEXT_SCALE_RANGE),
            flow_warn_per_second: clamp_u32(self.flow_warn_per_second, FLOW_WARN_PER_SECOND_RANGE),
            recording_offset_ms: self
                .recording_offset_ms
                .clamp(RECORDING_OFFSET_MS_RANGE.0, RECORDING_OFFSET_MS_RANGE.1),
            ai_providers: providers,
            ai_default_provider_id: default_provider_id,
            dismissed_tips: sanitize_dismissed_tips(&self.dismissed_tips),
            section_types: self.section_types.sanitized(),
            video_export_dir: self.video_export_dir.as_ref().and_then(|dir| {
                let cleaned: String = dir
                    .trim()
                    .chars()
                    .filter(|c| !c.is_control())
                    .take(VIDEO_EXPORT_DIR_MAX_CHARS)
                    .collect();
                let cleaned = cleaned.trim().to_owned();
                if cleaned.is_empty() {
                    None
                } else {
                    Some(cleaned)
                }
            }),
            video_export_fps: sanitized_video_fps(self.video_export_fps),
            panel_layout: self.panel_layout.clamped(),
            window_state: self.window_state.filter(valid_window_state),
            stage_window_state: self.stage_window_state.filter(valid_window_state),
            settings_window_state: self.settings_window_state.filter(valid_window_state),
            ..self
        }
    }

    /// Returns these settings with `patch` applied (and normalized).
    pub fn apply(&self, patch: SettingsPatch) -> Self {
        let mut next = self.clone();
        if let Some(v) = patch.ui_language {
            next.ui_language = v;
        }
        if let Some(v) = patch.ui_scale {
            next.ui_scale = v;
        }
        if let Some(v) = patch.check_updates_on_start {
            next.check_updates_on_start = v;
        }
        if let Some(v) = patch.editor_font_size {
            next.editor_font_size = v;
        }
        if let Some(v) = patch.panel_layout {
            next.panel_layout = v;
        }
        if let Some(v) = patch.settings_pane {
            next.settings_pane = v;
        }
        if let Some(v) = patch.audio_output_device {
            next.audio_output_device = v.filter(|id| !id.trim().is_empty());
        }
        if let Some(v) = patch.audio_input_device {
            next.audio_input_device = v.filter(|id| !id.trim().is_empty());
        }
        if let Some(v) = patch.recording_offset_ms {
            next.recording_offset_ms = v;
        }
        if let Some(v) = patch.audio_volume {
            next.audio_volume = v;
        }
        if let Some(v) = patch.count_in_enabled {
            next.count_in_enabled = v;
        }
        if let Some(v) = patch.count_in_bars {
            next.count_in_bars = v;
        }
        if let Some(v) = patch.stage_text_scale {
            next.stage_text_scale = v;
        }
        if let Some(v) = patch.count_adlibs {
            next.count_adlibs = v;
        }
        if let Some(v) = patch.rhyme_mode {
            next.rhyme_mode = v;
        }
        if let Some(v) = patch.flow_warn_per_second {
            next.flow_warn_per_second = v;
        }
        if let Some(v) = patch.ai_enabled {
            next.ai_enabled = v;
        }
        if let Some(v) = patch.ai_providers {
            next.ai_providers = v;
        }
        if let Some(v) = patch.ai_default_provider_id {
            next.ai_default_provider_id = v;
        }
        if let Some(v) = patch.ai_portable_keys {
            next.ai_portable_keys = v;
        }
        if let Some(v) = patch.ml_analysis_enabled {
            next.ml_analysis_enabled = v;
        }
        if let Some(v) = patch.ml_model_variant {
            next.ml_model_variant = v;
        }
        if let Some(v) = patch.tips_enabled {
            next.tips_enabled = v;
        }
        if let Some(v) = patch.dismissed_tips {
            next.dismissed_tips = v;
        }
        if let Some(v) = patch.section_types {
            next.section_types = v;
        }
        if let Some(v) = patch.video_export_dir {
            next.video_export_dir = v;
        }
        if let Some(v) = patch.video_export_resolution {
            next.video_export_resolution = v;
        }
        if let Some(v) = patch.video_export_fps {
            next.video_export_fps = v;
        }
        next.normalized()
    }
}

/// Outcome of reading the settings file.
#[derive(Debug)]
pub enum LoadOutcome {
    /// The file was read successfully.
    Loaded(Settings),
    /// No file yet: defaults.
    Missing(Settings),
    /// The file was unreadable; it was moved aside and defaults are used.
    Recovered {
        /// Default settings now in effect.
        settings: Settings,
        /// Where the broken file was moved to (if moving worked).
        backup: Option<PathBuf>,
        /// What went wrong.
        reason: String,
    },
}

impl LoadOutcome {
    /// The settings in effect.
    pub fn settings(&self) -> &Settings {
        match self {
            Self::Loaded(s) | Self::Missing(s) | Self::Recovered { settings: s, .. } => s,
        }
    }
}

/// Reads `path`. Never fails: a broken file is renamed to
/// `settings.json.broken` so the user's data is not silently lost.
pub fn load(path: &Path) -> LoadOutcome {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return LoadOutcome::Missing(Settings::default());
        }
        Err(err) => {
            return LoadOutcome::Recovered {
                settings: Settings::default(),
                backup: None,
                reason: err.to_string(),
            };
        }
    };
    match serde_json::from_str::<Settings>(&text) {
        Ok(settings) => LoadOutcome::Loaded(settings.normalized()),
        Err(err) => {
            let backup = path.with_extension("json.broken");
            let backup = std::fs::rename(path, &backup).ok().map(|()| backup);
            LoadOutcome::Recovered {
                settings: Settings::default(),
                backup,
                reason: err.to_string(),
            }
        }
    }
}

/// Writes `settings` to `path` atomically.
pub fn save(path: &Path, settings: &Settings) -> lwh_core::Result<()> {
    let json = serde_json::to_vec_pretty(settings)
        .map_err(|e| lwh_core::Error::InvalidArgument(e.to_string()))?;
    lwh_core::io::write_atomic(path, &json)
}

/// Settings held in Tauri state; all access goes through this lock.
#[derive(Debug)]
pub struct SettingsStore {
    path: PathBuf,
    current: Mutex<Settings>,
}

impl SettingsStore {
    /// Creates the store with already loaded settings.
    pub fn new(path: PathBuf, settings: Settings) -> Self {
        Self {
            path,
            current: Mutex::new(settings),
        }
    }

    /// A copy of the current settings.
    pub fn get(&self) -> Settings {
        self.lock().clone()
    }

    /// Applies `patch`, persists and returns the new settings. The in-memory
    /// value is updated even if writing fails, so the UI stays consistent; the
    /// write error is returned for logging.
    pub fn update(&self, patch: SettingsPatch) -> (Settings, lwh_core::Result<()>) {
        self.modify(|s| s.apply(patch))
    }

    /// Records the main window bounds and persists them.
    pub fn set_window_state(&self, state: WindowState) -> lwh_core::Result<()> {
        self.modify(|s| {
            Settings {
                window_state: Some(state),
                ..s.clone()
            }
            .normalized()
        })
        .1
    }

    /// Records the stage window bounds and persists them (B21, S13b).
    pub fn set_stage_window_state(&self, state: WindowState) -> lwh_core::Result<()> {
        self.modify(|s| {
            Settings {
                stage_window_state: Some(state),
                ..s.clone()
            }
            .normalized()
        })
        .1
    }

    /// Records the settings window bounds and persists them.
    pub fn set_settings_window_state(&self, state: WindowState) -> lwh_core::Result<()> {
        self.modify(|s| {
            Settings {
                settings_window_state: Some(state),
                ..s.clone()
            }
            .normalized()
        })
        .1
    }

    /// Records the preferred audio input device and persists it (S13).
    pub fn set_audio_input_device(&self, device_id: Option<String>) -> lwh_core::Result<()> {
        let clean = device_id.filter(|id| !id.trim().is_empty());
        self.modify(|s| {
            Settings {
                audio_input_device: clean.clone(),
                ..s.clone()
            }
            .normalized()
        })
        .1
    }

    /// Records the preferred audio output device and persists it.
    pub fn set_audio_output_device(&self, device_id: Option<String>) -> lwh_core::Result<()> {
        let clean = device_id.filter(|id| !id.trim().is_empty());
        self.modify(|s| {
            Settings {
                audio_output_device: clean.clone(),
                ..s.clone()
            }
            .normalized()
        })
        .1
    }

    fn modify(&self, f: impl FnOnce(&Settings) -> Settings) -> (Settings, lwh_core::Result<()>) {
        let mut guard = self.lock();
        let next = f(&guard);
        let result = if next == *guard {
            Ok(())
        } else {
            save(&self.path, &next)
        };
        *guard = next.clone();
        (next, result)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Settings> {
        // A poisoned lock only means another thread panicked mid-update; the
        // value itself is still a valid `Settings`.
        self.current
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_gives_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let outcome = load(&dir.path().join("settings.json"));
        assert!(matches!(outcome, LoadOutcome::Missing(_)));
        assert_eq!(*outcome.settings(), Settings::default());
    }

    #[test]
    fn round_trip_preserves_values() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let settings = Settings {
            ui_language: UiLanguageSetting::De,
            ui_scale: 150,
            editor_font_size: 20,
            window_state: Some(WindowState {
                x: 10.0,
                y: 20.0,
                width: 1300.0,
                height: 820.0,
                maximized: true,
            }),
            ..Settings::default()
        };
        save(&path, &settings).unwrap();
        let LoadOutcome::Loaded(loaded) = load(&path) else {
            panic!("expected Loaded");
        };
        assert_eq!(loaded, settings);
    }

    #[test]
    fn partial_file_fills_defaults_and_ignores_unknown_fields() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            r#"{ "uiLanguage": "en", "futureField": 42, "panelLayout": { "sidebarWidth": 250 } }"#,
        )
        .unwrap();
        let settings = load(&path).settings().clone();
        assert_eq!(settings.ui_language, UiLanguageSetting::En);
        assert_eq!(settings.panel_layout.sidebar_width, 250);
        assert_eq!(settings.panel_layout.inspector_width, 320);
        assert_eq!(settings.editor_font_size, 17);
    }

    #[test]
    fn ml_settings_default_off_patch_and_tolerate_unknown_variants() {
        let defaults = Settings::default();
        assert!(!defaults.ml_analysis_enabled);
        assert_eq!(defaults.ml_model_variant, MlModelVariant::Small0);
        let next = defaults.apply(SettingsPatch {
            ml_analysis_enabled: Some(true),
            ml_model_variant: Some(MlModelVariant::Final0),
            ..SettingsPatch::default()
        });
        assert!(next.ml_analysis_enabled);
        assert_eq!(next.ml_model_variant, MlModelVariant::Final0);

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            r#"{ "uiLanguage": "de", "mlAnalysisEnabled": true, "mlModelVariant": "large7" }"#,
        )
        .unwrap();
        let LoadOutcome::Loaded(loaded) = load(&path) else {
            panic!("an unknown model variant must not discard the file");
        };
        assert_eq!(loaded.ui_language, UiLanguageSetting::De);
        assert!(loaded.ml_analysis_enabled);
        assert_eq!(loaded.ml_model_variant, MlModelVariant::Small0);
    }

    #[test]
    fn tips_default_on_and_dismissed_tips_are_sanitized() {
        let defaults = Settings::default();
        assert!(defaults.tips_enabled);
        assert!(defaults.dismissed_tips.is_empty());
        let long_id = "x".repeat(DISMISSED_TIP_MAX_CHARS + 10);
        let many: Vec<String> = (0..(DISMISSED_TIPS_MAX + 5))
            .map(|i| format!("tip-{i}"))
            .collect();
        let mut patch_tips = vec![
            " bpm-half-double ".to_string(),
            "bpm-half-double".to_string(),
            String::new(),
            "   ".to_string(),
            long_id.clone(),
        ];
        patch_tips.extend(many);
        let next = defaults.apply(SettingsPatch {
            tips_enabled: Some(false),
            dismissed_tips: Some(patch_tips),
            ..SettingsPatch::default()
        });
        assert!(!next.tips_enabled);
        assert_eq!(next.dismissed_tips.len(), DISMISSED_TIPS_MAX);
        assert_eq!(next.dismissed_tips[0], "bpm-half-double");
        assert_eq!(
            next.dismissed_tips[1].chars().count(),
            DISMISSED_TIP_MAX_CHARS
        );
        // An omitted patch field leaves the list untouched.
        let untouched = next.apply(SettingsPatch {
            tips_enabled: Some(true),
            ..SettingsPatch::default()
        });
        assert!(untouched.tips_enabled);
        assert_eq!(untouched.dismissed_tips, next.dismissed_tips);
    }

    #[test]
    fn tips_fields_load_from_partial_file_and_default_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            r#"{ "uiLanguage": "de", "dismissedTips": [" bpm ", "bpm", ""] }"#,
        )
        .unwrap();
        let LoadOutcome::Loaded(loaded) = load(&path) else {
            panic!("expected Loaded");
        };
        assert!(loaded.tips_enabled, "missing tipsEnabled defaults to on");
        assert_eq!(loaded.dismissed_tips, vec!["bpm".to_string()]);
        std::fs::write(&path, r#"{ "tipsEnabled": false }"#).unwrap();
        let settings = load(&path).settings().clone();
        assert!(!settings.tips_enabled);
        assert!(settings.dismissed_tips.is_empty());
    }

    #[test]
    fn video_export_settings_default_sanitize_and_patch() {
        let defaults = Settings::default();
        assert_eq!(defaults.video_export_dir, None);
        assert_eq!(
            defaults.video_export_resolution,
            VideoExportResolution::P720
        );
        assert_eq!(defaults.video_export_fps, VIDEO_EXPORT_FPS_DEFAULT);
        assert_eq!(VideoExportResolution::P720.dimensions(), (1280, 720));
        assert_eq!(VideoExportResolution::P480.dimensions(), (854, 480));

        // Unknown fps snaps to the default; whitespace-only dir clears.
        let next = defaults.apply(SettingsPatch {
            video_export_dir: Some(Some("  C:\\Videos  ".into())),
            video_export_resolution: Some(VideoExportResolution::P1080),
            video_export_fps: Some(17),
            ..SettingsPatch::default()
        });
        assert_eq!(next.video_export_dir.as_deref(), Some("C:\\Videos"));
        assert_eq!(next.video_export_resolution, VideoExportResolution::P1080);
        assert_eq!(next.video_export_fps, VIDEO_EXPORT_FPS_DEFAULT);

        // An omitted patch field leaves the values untouched; explicit null clears the dir.
        let untouched = next.apply(SettingsPatch::default());
        assert_eq!(untouched.video_export_dir, next.video_export_dir);
        let cleared = next.apply(SettingsPatch {
            video_export_dir: Some(None),
            video_export_fps: Some(60),
            ..SettingsPatch::default()
        });
        assert_eq!(cleared.video_export_dir, None);
        assert_eq!(cleared.video_export_fps, 60);
    }

    #[test]
    fn video_export_fields_load_from_partial_file_and_tolerate_unknown_resolution() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(
            &path,
            r#"{ "videoExportDir": "D:\\Clips", "videoExportResolution": "p4k", "videoExportFps": 25 }"#,
        )
        .unwrap();
        let LoadOutcome::Loaded(loaded) = load(&path) else {
            panic!("an unknown resolution must not discard the file");
        };
        assert_eq!(loaded.video_export_dir.as_deref(), Some("D:\\Clips"));
        assert_eq!(loaded.video_export_resolution, VideoExportResolution::P720);
        assert_eq!(loaded.video_export_fps, 25);
    }

    #[test]
    fn broken_file_is_moved_aside_and_defaults_are_used() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{ not json").unwrap();
        let outcome = load(&path);
        let LoadOutcome::Recovered {
            settings, backup, ..
        } = outcome
        else {
            panic!("expected Recovered");
        };
        assert_eq!(settings, Settings::default());
        let backup = backup.unwrap();
        assert_eq!(std::fs::read_to_string(backup).unwrap(), "{ not json");
        assert!(!path.exists());
    }

    #[test]
    fn values_are_clamped() {
        let patched = Settings::default().apply(SettingsPatch {
            ui_scale: Some(370),
            editor_font_size: Some(4),
            audio_volume: Some(150),
            count_in_bars: Some(7),
            stage_text_scale: Some(20),
            panel_layout: Some(PanelLayout {
                sidebar_width: 9999,
                inspector_width: 10,
                timeline_height: 1000,
                ..PanelLayout::default()
            }),
            ..SettingsPatch::default()
        });
        assert_eq!(patched.ui_scale, 200);
        assert_eq!(patched.editor_font_size, 14);
        assert_eq!(patched.audio_volume, 100);
        assert_eq!(patched.count_in_bars, 2);
        assert_eq!(patched.stage_text_scale, 60);
        assert_eq!(patched.panel_layout.sidebar_width, 320);
        assert_eq!(patched.panel_layout.inspector_width, 280);
        assert_eq!(patched.panel_layout.timeline_height, 360);
    }

    #[test]
    fn patch_changes_only_given_fields() {
        let base = Settings {
            editor_font_size: 22,
            ..Settings::default()
        };
        let patched = base.apply(SettingsPatch {
            ui_language: Some(UiLanguageSetting::De),
            ..SettingsPatch::default()
        });
        assert_eq!(patched.ui_language, UiLanguageSetting::De);
        assert_eq!(patched.editor_font_size, 22);
    }

    #[test]
    fn patch_deserializes_from_partial_camel_case_json() {
        let patch: SettingsPatch = serde_json::from_str(r#"{ "uiScale": 125 }"#).unwrap();
        assert_eq!(patch.ui_scale, Some(125));
        assert_eq!(patch.ui_language, None);
        assert_eq!(patch.audio_output_device, None);

        let clear_dev: SettingsPatch =
            serde_json::from_str(r#"{ "audioOutputDevice": null }"#).unwrap();
        assert_eq!(clear_dev.audio_output_device, Some(None));

        let set_dev: SettingsPatch =
            serde_json::from_str(r#"{ "audioOutputDevice": "wasapi:1" }"#).unwrap();
        assert_eq!(set_dev.audio_output_device, Some(Some("wasapi:1".into())));

        let mut base = Settings {
            audio_output_device: Some("wasapi:1".into()),
            ..Settings::default()
        };
        base = base.apply(patch);
        assert_eq!(base.audio_output_device.as_deref(), Some("wasapi:1"));
        base = base.apply(clear_dev);
        assert_eq!(base.audio_output_device, None);
    }

    #[test]
    fn store_persists_updates_and_skips_noop_writes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("cfg/settings.json");
        let store = SettingsStore::new(path.clone(), Settings::default());

        let (_, noop) = store.update(SettingsPatch::default());
        noop.unwrap();
        assert!(!path.exists(), "unchanged settings must not be written");

        let (next, result) = store.update(SettingsPatch {
            ui_scale: Some(120),
            ..SettingsPatch::default()
        });
        result.unwrap();
        assert_eq!(next.ui_scale, 120);
        assert_eq!(load(&path).settings().ui_scale, 120);
        assert_eq!(store.get().ui_scale, 120);
    }

    #[test]
    fn invalid_window_state_is_dropped() {
        let settings = Settings {
            window_state: Some(WindowState {
                x: f64::INFINITY,
                y: 0.0,
                width: 100.0,
                height: 100.0,
                maximized: false,
            }),
            ..Settings::default()
        }
        .normalized();
        assert_eq!(settings.window_state, None);
    }

    #[test]
    fn stage_window_state_round_trips_and_is_validated() {
        // B21 (S13b): the stage window remembers its screen and size.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let stage = WindowState {
            x: 1920.0,
            y: 0.0,
            width: 1280.0,
            height: 720.0,
            maximized: true,
        };
        let settings = Settings {
            stage_window_state: Some(stage),
            ..Settings::default()
        };
        save(&path, &settings).unwrap();
        let LoadOutcome::Loaded(loaded) = load(&path) else {
            panic!("expected Loaded");
        };
        assert_eq!(loaded.stage_window_state, Some(stage));
        let broken = Settings {
            stage_window_state: Some(WindowState {
                width: -1.0,
                ..stage
            }),
            ..Settings::default()
        }
        .normalized();
        assert_eq!(broken.stage_window_state, None);
    }

    #[test]
    fn settings_window_state_round_trips_and_is_validated() {
        // The settings window is resizable now and remembers its bounds.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let bounds = WindowState {
            x: 120.0,
            y: 80.0,
            width: 1024.0,
            height: 700.0,
            maximized: false,
        };
        let settings = Settings {
            settings_window_state: Some(bounds),
            ..Settings::default()
        };
        save(&path, &settings).unwrap();
        let LoadOutcome::Loaded(loaded) = load(&path) else {
            panic!("expected Loaded");
        };
        assert_eq!(loaded.settings_window_state, Some(bounds));
        let broken = Settings {
            settings_window_state: Some(WindowState {
                height: 0.0,
                ..bounds
            }),
            ..Settings::default()
        }
        .normalized();
        assert_eq!(broken.settings_window_state, None);
    }

    #[test]
    fn section_types_are_sanitized_and_patched() {
        let mut types = SectionTypes::default();
        types.hook.label = "  Refrain\u{7}  mit einem sehr langen Namen, der zu lang ist  ".into();
        types.hook.color = Some(SectionColor::Violet);
        types.hook.bars_per_line = Some(2.0);
        types.verse.bars_per_line = Some(3.0);
        types.bridge.label = "   ".into();
        let next = Settings::default().apply(SettingsPatch {
            section_types: Some(types),
            ..SettingsPatch::default()
        });
        assert_eq!(
            next.section_types.hook.label.chars().count(),
            SECTION_LABEL_MAX_CHARS
        );
        assert!(next.section_types.hook.label.starts_with("Refrain mit"));
        assert_eq!(next.section_types.hook.color, Some(SectionColor::Violet));
        assert_eq!(next.section_types.hook.bars_per_line, Some(2.0));
        assert_eq!(next.section_types.verse.bars_per_line, None);
        assert_eq!(next.section_types.bridge.label, "");
    }

    #[test]
    fn section_types_read_leniently_and_old_files_stay_valid() {
        // Files from before S15 have no `sectionTypes` at all.
        let old: Settings = serde_json::from_str(r#"{"uiScale": 150}"#).unwrap();
        assert_eq!(old.section_types, SectionTypes::default());
        // An unknown colour (newer LWH) only drops that colour.
        let newer: Settings = serde_json::from_str(
            r#"{"sectionTypes": {"hook": {"label": "Chorus", "color": "neonGreen"}, "outro": {"color": "teal"}}}"#,
        )
        .unwrap();
        assert_eq!(newer.section_types.hook.label, "Chorus");
        assert_eq!(newer.section_types.hook.color, None);
        assert_eq!(newer.section_types.outro.color, Some(SectionColor::Teal));
        // A broken value keeps the rest of the file.
        let broken: Settings =
            serde_json::from_str(r#"{"uiScale": 120, "sectionTypes": 42}"#).unwrap();
        assert_eq!(broken.ui_scale, 120);
        assert_eq!(broken.section_types, SectionTypes::default());
    }

    /// The browser demo (`MockBackend`) reads its defaults from this JSON file;
    /// keep it identical to `Settings::default()`.
    #[test]
    fn frontend_default_settings_match() {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/lib/backend/default-settings.json");
        let text = std::fs::read_to_string(&path).unwrap();
        let frontend: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            frontend,
            serde_json::to_value(Settings::default()).unwrap(),
            "update {}",
            path.display()
        );
    }

    #[test]
    fn serializes_camel_case() {
        let json = serde_json::to_value(Settings::default()).unwrap();
        assert_eq!(json["uiLanguage"], "system");
        assert_eq!(json["panelLayout"]["inspectorTab"], "preview");
        assert_eq!(json["schemaVersion"], 1);
    }
}
