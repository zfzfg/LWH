//! Project schema (single source of truth) and migrations (plan D14).
//!
//! Domain types are exported to TypeScript via `specta` (`src-tauri/src/ipc.rs`)
//! so Rust and the frontend never drift. File I/O and migrations arrive in S09.

use serde::{Deserialize, Serialize};

/// Current project schema version.
pub const PROJECT_SCHEMA_VERSION: u32 = 1;

/// Song language used for phonetics and spell checking (plan §2.5).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum SongLanguage {
    /// German.
    De,
    /// English.
    En,
}

/// Kind of a song section; drives colour and analysis heuristics.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum SectionKind {
    /// Song intro.
    Intro,
    /// Verse.
    Verse,
    /// Pre-chorus / build-up.
    PreChorus,
    /// Hook / chorus.
    Hook,
    /// Bridge.
    Bridge,
    /// Instrumental drop.
    Drop,
    /// Outro.
    Outro,
}

/// Origin of the beat grid.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum GridSource {
    /// Automatically detected from the audio.
    Analysis,
    /// Edited or entered manually by the user.
    Manual,
}

/// Descriptive metadata of a project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ProjectMeta {
    /// Song or project title.
    pub title: String,
    /// Optional artist or producer name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub artist: Option<String>,
    /// Language of the lyrics.
    pub song_language: SongLanguage,
    /// Optional mood description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub mood: Option<String>,
    /// Optional song theme.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub theme: Option<String>,
    /// Topic keywords.
    pub keywords: Vec<String>,
    /// Creation timestamp (ISO 8601 UTC).
    pub created_at: String,
    /// Last modification timestamp (ISO 8601 UTC).
    pub modified_at: String,
}

/// Reference and properties of the backing audio beat (non-destructive).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ProjectAudio {
    /// Absolute path to the audio file on disk.
    pub path: String,
    /// Optional path relative to the `.lwh` project file (S09).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub relative_path: Option<String>,
    /// Base file name with extension.
    pub file_name: String,
    /// Content hash (`blake3:…`).
    pub hash: String,
    /// Duration in seconds.
    pub duration_sec: f64,
    /// Original sample rate in Hz.
    pub sample_rate: u32,
    /// Original channel count.
    pub channels: u16,
}

/// Constant-tempo musical beat grid (plan D09).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Grid {
    /// Beats per minute.
    pub bpm: f64,
    /// Beats (numerator) per bar.
    pub beats_per_bar: u32,
    /// Beat unit (denominator: 2, 4 or 8).
    pub beat_unit: u32,
    /// Position of the first downbeat (bar 1, beat 1) in seconds.
    pub first_downbeat_sec: f64,
    /// Whether the grid came from analysis or manual edits.
    pub source: GridSource,
    /// Prevents accidental edits or overwrites during re-analysis.
    pub locked: bool,
}

/// Manual timing override for a single lyric line (tap-to-sync, S08).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LineTiming {
    /// 0-based line index within the section.
    pub line: u32,
    /// Explicit start time in seconds.
    pub start_sec: f64,
}

/// A structural section of the song, coupled to bars and lyrics.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Section {
    /// Stable unique section identifier.
    pub id: String,
    /// Structural type (intro, verse, hook, …).
    pub kind: SectionKind,
    /// User-editable display name.
    pub name: String,
    /// 0-based start bar index (UI displays 1-based).
    pub start_bar: u32,
    /// Length in bars (≥ 1).
    pub bar_count: u32,
    /// Number of bars represented by each line (`0.5`, `1` or `2`).
    pub bars_per_line: f64,
    /// Section lyrics separated by `\n` (empty line = rest bar).
    pub lyrics: String,
    /// Per-line manual timing overrides.
    pub timing: Vec<LineTiming>,
}

/// Lyrics preserved from a deleted section so work is never lost.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct OrphanedLyric {
    /// Name of the section the lyrics belonged to.
    pub from_section_name: String,
    /// Removed lyric text.
    pub text: String,
    /// Removal timestamp (ISO 8601 UTC).
    pub removed_at: String,
}

/// Complete LWH project (plan §2.3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Project {
    /// Schema version (`1`).
    pub schema_version: u32,
    /// Unique project identifier (UUID).
    pub id: String,
    /// Project metadata.
    pub meta: ProjectMeta,
    /// Imported backing audio reference.
    pub audio: ProjectAudio,
    /// Musical grid (populated in S05, `None` right after raw audio import).
    pub grid: Option<Grid>,
    /// Ordered, contiguous sections (D10).
    pub sections: Vec<Section>,
    /// Unbound scratchpad notes.
    pub notes: String,
    /// Lyrics salvaged from removed sections.
    pub orphaned_lyrics: Vec<OrphanedLyric>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_json_round_trip() {
        let project = Project {
            schema_version: PROJECT_SCHEMA_VERSION,
            id: "00000000-0000-0000-0000-000000000001".into(),
            meta: ProjectMeta {
                title: "Midnight".into(),
                artist: Some("LWH".into()),
                song_language: SongLanguage::En,
                mood: None,
                theme: None,
                keywords: vec!["night".into()],
                created_at: "2026-12-09T00:00:00Z".into(),
                modified_at: "2026-12-09T00:00:00Z".into(),
            },
            audio: ProjectAudio {
                path: "beat.mp3".into(),
                relative_path: None,
                file_name: "beat.mp3".into(),
                hash: "blake3:abc".into(),
                duration_sec: 120.5,
                sample_rate: 44_100,
                channels: 2,
            },
            grid: Some(Grid {
                bpm: 92.0,
                beats_per_bar: 4,
                beat_unit: 4,
                first_downbeat_sec: 0.5,
                source: GridSource::Analysis,
                locked: false,
            }),
            sections: vec![Section {
                id: "sec-1".into(),
                kind: SectionKind::Verse,
                name: "Verse 1".into(),
                start_bar: 0,
                bar_count: 16,
                bars_per_line: 1.0,
                lyrics: "Line one\nLine two".into(),
                timing: vec![LineTiming {
                    line: 0,
                    start_sec: 0.5,
                }],
            }],
            notes: String::new(),
            orphaned_lyrics: Vec::new(),
        };
        let json = serde_json::to_value(&project).unwrap();
        assert_eq!(json["meta"]["songLanguage"], "en");
        assert!(json["meta"].get("mood").is_none());
        let parsed: Project = serde_json::from_value(json).unwrap();
        assert_eq!(parsed, project);
    }
}
