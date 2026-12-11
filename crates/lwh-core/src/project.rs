//! Project schema (single source of truth) and migrations (plan D14).
//!
//! Domain types are exported to TypeScript via `specta` (`src-tauri/src/ipc.rs`)
//! so Rust and the frontend never drift. Serialization, validation, relative
//! audio lookup and schema migrations live here (plan S09).

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::analysis::structure::KeyEstimate;
use crate::{Error, Result};

/// Identifier written into every `.lwh` file (`format` field).
pub const PROJECT_FORMAT: &str = "lwh-project";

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

/// One constant-tempo stretch of a variable-tempo grid (plan S06b, extends D09).
///
/// Segments partition the bars: segment *i* covers bars
/// `[start_bar, start_bar_of_next)` (the last one extends to the audio end).
/// `start_sec` is the downbeat time of `start_bar`; keeping it explicit lets
/// each segment carry its own fitted phase, so a tempo change does not have to
/// land exactly on the previous segment's bar line.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct TempoSegment {
    /// 0-based index of the first bar played at this tempo.
    pub start_bar: u32,
    /// Beats per minute inside this segment (counts `beat_unit` beats).
    pub bpm: f64,
    /// Downbeat time of `start_bar` in seconds.
    pub start_sec: f64,
}

/// Musical beat grid (plan D09; variable tempo via `tempo_segments`, S06b).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Grid {
    /// Beats per minute of the first (or only) tempo segment.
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
    /// Tempo segments; empty means constant tempo at `bpm` (legacy grids).
    /// When non-empty the first segment starts at bar 0 and its `bpm` equals
    /// this `bpm` field.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tempo_segments: Vec<TempoSegment>,
}

/// Tolerance added to dimensionless bar/beat quotients before `floor()`:
/// at exact bar/beat lines the quotient can land a few ulp below the
/// integer, which would otherwise report the previous bar/beat. Mirrors
/// `LINE_EPSILON` in the frontend grid math.
const LINE_EPSILON: f64 = 1e-9;

impl Grid {
    /// Effective tempo segments (a synthetic constant segment when empty).
    pub fn segments(&self) -> Vec<TempoSegment> {
        if self.tempo_segments.is_empty() {
            vec![TempoSegment {
                start_bar: 0,
                bpm: self.bpm,
                start_sec: self.first_downbeat_sec,
            }]
        } else {
            self.tempo_segments.clone()
        }
    }

    /// Segment governing `bar` (greatest `start_bar` ≤ `bar`).
    pub fn segment_at_bar(&self, bar: u32) -> TempoSegment {
        self.segment_at_bar_wide(i64::from(bar))
    }

    /// Wide variant of [`Grid::segment_at_bar`] for `i64` bars beyond
    /// `u32::MAX` (section ends near the limit): every segment qualifies,
    /// so the last segment governs instead of truncating the bar.
    fn segment_at_bar_wide(&self, bar: i64) -> TempoSegment {
        let segments = self.segments();
        let mut best: Option<&TempoSegment> = None;
        for seg in &segments {
            if i64::from(seg.start_bar) <= bar {
                best = Some(seg);
            }
        }
        // `segments()` never yields an empty list.
        best.cloned().unwrap_or(TempoSegment {
            start_bar: 0,
            bpm: self.bpm,
            start_sec: self.first_downbeat_sec,
        })
    }

    /// Bar length in seconds for a tempo of `bpm` unit beats per minute.
    pub fn bar_duration_for_bpm(&self, bpm: f64) -> f64 {
        f64::from(self.beats_per_bar.max(1)) * 60.0 / bpm.max(1e-9)
    }

    /// Bar length of `bar` in seconds under this grid's tempo map.
    pub fn bar_duration_sec(&self, bar: u32) -> f64 {
        self.bar_duration_for_bpm(self.segment_at_bar(bar).bpm)
    }

    /// Start time of 0-based `bar` (negative bars extrapolate segment 0).
    pub fn bar_start_sec(&self, bar: i64) -> f64 {
        if bar < 0 {
            let seg = self.segment_at_bar(0);
            let dur = self.bar_duration_for_bpm(seg.bpm);
            return seg.start_sec + bar as f64 * dur;
        }
        let seg = self.segment_at_bar_wide(bar);
        let dur = self.bar_duration_for_bpm(seg.bpm);
        seg.start_sec + (bar as f64 - f64::from(seg.start_bar)) * dur
    }

    /// Time of global 0-based beat `beat_index` (0 = first downbeat's beat 1).
    ///
    /// Beats subdivide the bar's actual span (`bar_start_sec(bar + 1)` minus
    /// `bar_start_sec(bar)`), so a bar stretched or truncated at a tempo
    /// change (S06c) still maps linearly, matching `bar_position_sec`.
    pub fn beat_time_sec(&self, beat_index: i64) -> f64 {
        let per_bar = i64::from(self.beats_per_bar.max(1));
        let bar = beat_index.div_euclid(per_bar);
        let in_bar = beat_index.rem_euclid(per_bar);
        let unit = self.beat_unit_sec(bar);
        self.bar_start_sec(bar) + in_bar as f64 * unit
    }

    /// Seconds per beat inside `bar`: the actual span divided by the beats
    /// per bar, falling back to the segment tempo for degenerate spans.
    fn beat_unit_sec(&self, bar: i64) -> f64 {
        let per_bar = f64::from(self.beats_per_bar.max(1));
        let span = self.bar_start_sec(bar.saturating_add(1)) - self.bar_start_sec(bar);
        if span > 0.0 {
            span / per_bar
        } else {
            60.0 / self.segment_at_bar_wide(bar.max(0)).bpm.max(1e-9)
        }
    }

    /// All bar start times from bar 0 while `start < duration_sec`
    /// (plus the first start at/after the duration, for range checks).
    pub fn bar_start_times(&self, duration_sec: f64) -> Vec<f64> {
        let mut starts = Vec::new();
        let mut bar: i64 = 0;
        loop {
            let t = self.bar_start_sec(bar);
            starts.push(t);
            if t >= duration_sec || starts.len() > 1_000_000 {
                break;
            }
            bar += 1;
        }
        starts
    }

    /// 0-based bar index containing `sec` (negative in the pre-roll; the
    /// segment governing `sec` is found by `start_sec`, so a bar that is
    /// truncated/extended at a tempo change still maps consistently).
    pub fn bar_index_at_sec(&self, sec: f64) -> i64 {
        let segments = self.segments();
        // Segment whose start_sec is the greatest one ≤ sec (segment 0 in
        // the pre-roll, extrapolated backwards).
        let mut idx = 0usize;
        for (i, seg) in segments.iter().enumerate() {
            if seg.start_sec <= sec {
                idx = i;
            } else {
                break;
            }
        }
        let seg = &segments[idx];
        let dur = self.bar_duration_for_bpm(seg.bpm);
        if dur <= 0.0 {
            // Zero-length bars (infinite BPM only): stay at the governing
            // segment's first bar, like the frontend `barIndexAtSec`.
            return i64::from(seg.start_bar);
        }
        let rel = (sec - seg.start_sec) / dur + LINE_EPSILON;
        #[allow(clippy::cast_possible_truncation)]
        let bars_in = rel.floor() as i64;
        let bar = i64::from(seg.start_bar).saturating_add(bars_in);
        // A gap between this segment's last bar line and the next segment's
        // start stretches the last bar (S06c), matching `bar_start_sec`.
        match segments.get(idx + 1) {
            Some(next) if sec < next.start_sec => bar.min(i64::from(next.start_bar) - 1),
            _ => bar,
        }
    }

    /// Global 0-based beat index containing `sec` (may be negative).
    pub fn beat_index_at_sec(&self, sec: f64) -> i64 {
        let bar = self.bar_index_at_sec(sec);
        let unit = self.beat_unit_sec(bar);
        if unit <= 0.0 {
            return bar.saturating_mul(i64::from(self.beats_per_bar.max(1)));
        }
        let in_bar = ((sec - self.bar_start_sec(bar)) / unit + LINE_EPSILON).floor() as i64;
        let in_bar = in_bar.clamp(0, i64::from(self.beats_per_bar.max(1)) - 1);
        bar.saturating_mul(i64::from(self.beats_per_bar.max(1)))
            .saturating_add(in_bar)
    }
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

/// Persisted loop range in the project's optional UI state (plan S09).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ProjectLoop {
    /// Loop start in seconds.
    pub start_sec: f64,
    /// Loop end in seconds.
    pub end_sec: f64,
    /// Whether the loop is currently active.
    pub enabled: bool,
}

/// Flow density target of a project (plan S11): relaxed ≈ 2 syllables per
/// beat, normal ≈ 3, double-time ≈ 4+.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum FlowTarget {
    /// Relaxed flow (about 2 syllables per beat).
    Relaxed,
    /// Normal flow (about 3 syllables per beat).
    Normal,
    /// Double-time flow (about 4+ syllables per beat).
    Double,
}

/// Optional per-project UI state saved alongside the document (plan S09, B20).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase", default)]
pub struct ProjectUiState {
    /// Whether the vocal-space strip is visible on the timeline.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub show_vocal_space: Option<bool>,
    /// Whether lyrics auto-follow playback ("Lyrics mitlaufen lassen", B20).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub follow_lyrics: Option<bool>,
    /// Last loop boundaries and active flag.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub loop_range: Option<ProjectLoop>,
    /// Estimated musical key (S06/S09).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub key: Option<KeyEstimate>,
    /// Find & replace: case-sensitive toggle (B20).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub find_case_sensitive: Option<bool>,
    /// Find & replace: whole-word toggle (B20).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub find_whole_word: Option<bool>,
    /// Flow density target (S11).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub flow_target: Option<FlowTarget>,
}

/// One scratch-track recording placed on the timeline (plan S13, concept 2.4).
///
/// The audio itself lives as a WAV file inside the project's takes folder
/// (`<project>.takes/`, or the app-data takes folder while unsaved); only
/// this metadata travels inside the `.lwh` file. `start_sec` is the
/// timeline position of the first take sample *after* latency compensation
/// (device round-trip latency plus the user's manual offset), so playback
/// lines up with the beat (±10 ms after calibration). `offset_ms` records
/// the manual part of that compensation for transparency; nudging a take
/// in the UI moves `start_sec` and adjusts `offset_ms` by the same delta.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Take {
    /// Stable unique take identifier.
    pub id: String,
    /// User-editable display name (e.g. "Take 3").
    pub name: String,
    /// Bare WAV file name inside the takes folder (no path separators).
    pub file_name: String,
    /// Timeline position in seconds of the first take sample.
    pub start_sec: f64,
    /// Recording length in seconds.
    pub duration_sec: f64,
    /// Sample rate of the recorded WAV in Hz.
    pub sample_rate: u32,
    /// Channel count of the recorded WAV (1 = mono downmix).
    pub channels: u16,
    /// Recording timestamp (ISO 8601 UTC).
    pub created_at: String,
    /// Whether the take is silenced in the mix.
    pub muted: bool,
    /// Whether this take solos (any solo take mutes all non-solo takes).
    pub solo: bool,
    /// Relative take volume (`0.0..=1.0`).
    pub volume: f32,
    /// Manual latency compensation in milliseconds applied at record time
    /// (from settings; nudges adjust it together with `start_sec`).
    pub offset_ms: i32,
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
    /// Scratch-track recordings placed on the timeline (S13). Empty (and
    /// omitted from the file) for projects without takes; older files
    /// without the field deserialize to an empty list.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub takes: Vec<Take>,
    /// Optional persisted UI state (S09).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub ui: Option<ProjectUiState>,
}

/// Single sequential migration step from `from_version` to `from_version + 1`.
#[derive(Debug, Clone, Copy)]
pub struct MigrationStep {
    /// Source schema version handled by this step.
    pub from_version: u32,
    /// Mutates the raw JSON object in place to reach `from_version + 1`.
    pub migrate: fn(&mut Map<String, Value>) -> Result<()>,
}

/// Registered migrations (empty while schema v1 is current; exercised in tests).
const MIGRATIONS: &[MigrationStep] = &[];

/// Validates structural and numeric invariants of `project` (plan §2.3, D10).
pub fn validate_project(project: &Project) -> Result<()> {
    if project.schema_version != PROJECT_SCHEMA_VERSION {
        return Err(Error::InvalidProject(format!(
            "expected schemaVersion {PROJECT_SCHEMA_VERSION}, got {}",
            project.schema_version
        )));
    }
    if project.id.trim().is_empty() {
        return Err(Error::InvalidProject("project id must not be empty".into()));
    }
    if project.audio.file_name.trim().is_empty() {
        return Err(Error::InvalidProject(
            "audio.fileName must not be empty".into(),
        ));
    }
    if !project.audio.duration_sec.is_finite() || project.audio.duration_sec <= 0.0 {
        return Err(Error::InvalidProject(
            "audio.durationSec must be finite and positive".into(),
        ));
    }
    if project.audio.sample_rate == 0 || project.audio.channels == 0 {
        return Err(Error::InvalidProject(
            "audio.sampleRate and audio.channels must be positive".into(),
        ));
    }
    if let Some(grid) = &project.grid {
        validate_grid(grid)?;
    }
    validate_sections(&project.sections)?;
    validate_takes(&project.takes)?;
    Ok(())
}

/// Validates scratch-track metadata (plan S13): unique ids and file names,
/// bare `.wav` file names (no path traversal into the takes folder), and
/// finite, in-range numbers.
fn validate_takes(takes: &[Take]) -> Result<()> {
    for (index, take) in takes.iter().enumerate() {
        if take.id.trim().is_empty() {
            return Err(Error::InvalidProject(format!(
                "take at index {index} has an empty id"
            )));
        }
        if takes[..index].iter().any(|other| other.id == take.id) {
            return Err(Error::InvalidProject(format!(
                "duplicate take id '{}'",
                take.id
            )));
        }
        let file_name = take.file_name.trim();
        if !crate::audio::is_valid_take_file_name(file_name) {
            return Err(Error::InvalidProject(format!(
                "take '{}' fileName must be a bare .wav file name (got '{}')",
                take.name, take.file_name
            )));
        }
        if takes[..index]
            .iter()
            .any(|other| other.file_name.eq_ignore_ascii_case(file_name))
        {
            return Err(Error::InvalidProject(format!(
                "duplicate take fileName '{}'",
                take.file_name
            )));
        }
        if !take.start_sec.is_finite() || take.start_sec < 0.0 {
            return Err(Error::InvalidProject(format!(
                "take '{}' startSec must be finite and >= 0",
                take.name
            )));
        }
        if !take.duration_sec.is_finite() || take.duration_sec <= 0.0 {
            return Err(Error::InvalidProject(format!(
                "take '{}' durationSec must be finite and positive",
                take.name
            )));
        }
        if take.sample_rate == 0 || take.channels == 0 || take.channels > 8 {
            return Err(Error::InvalidProject(format!(
                "take '{}' sampleRate/channels out of range",
                take.name
            )));
        }
        if !take.volume.is_finite() || !(0.0..=1.0).contains(&take.volume) {
            return Err(Error::InvalidProject(format!(
                "take '{}' volume must be within 0..=1",
                take.name
            )));
        }
        if !(-2_000..=2_000).contains(&take.offset_ms) {
            return Err(Error::InvalidProject(format!(
                "take '{}' offsetMs out of range",
                take.name
            )));
        }
    }
    Ok(())
}

/// Folder holding a saved project's take WAV files (plan S13): the take
/// folder sits next to the `.lwh` file, named after the project file stem
/// (`song.lwh` → `song.takes/`). Returns `None` without a usable file stem.
pub fn takes_dir_for_project_file(project_file: &Path) -> Option<PathBuf> {
    let stem = project_file.file_stem()?;
    if stem.is_empty() {
        return None;
    }
    let mut folder = stem.to_os_string();
    folder.push(".takes");
    Some(project_file.with_file_name(folder))
}

fn validate_grid(grid: &Grid) -> Result<()> {
    if !grid.bpm.is_finite() || grid.bpm <= 0.0 {
        return Err(Error::InvalidProject(
            "grid.bpm must be finite and positive".into(),
        ));
    }
    if grid.beats_per_bar == 0 {
        return Err(Error::InvalidProject(
            "grid.beatsPerBar must be at least 1".into(),
        ));
    }
    if !matches!(grid.beat_unit, 2 | 4 | 8) {
        return Err(Error::InvalidProject(format!(
            "grid.beatUnit must be 2, 4 or 8 (got {})",
            grid.beat_unit
        )));
    }
    if !grid.first_downbeat_sec.is_finite() {
        return Err(Error::InvalidProject(
            "grid.firstDownbeatSec must be finite".into(),
        ));
    }
    if !grid.tempo_segments.is_empty() {
        if grid.tempo_segments[0].start_bar != 0 {
            return Err(Error::InvalidProject(
                "first tempo segment must start at bar 0".into(),
            ));
        }
        let mut prev_bar: Option<u32> = None;
        let mut prev_sec: Option<f64> = None;
        for seg in &grid.tempo_segments {
            if !seg.bpm.is_finite() || seg.bpm <= 0.0 {
                return Err(Error::InvalidProject(
                    "tempo segment bpm must be finite and positive".into(),
                ));
            }
            if !seg.start_sec.is_finite() {
                return Err(Error::InvalidProject(
                    "tempo segment startSec must be finite".into(),
                ));
            }
            if let Some(prev) = prev_bar
                && seg.start_bar <= prev
            {
                return Err(Error::InvalidProject(
                    "tempo segments must have strictly increasing startBar".into(),
                ));
            }
            if let Some(prev) = prev_sec
                && seg.start_sec <= prev
            {
                return Err(Error::InvalidProject(
                    "tempo segments must have strictly increasing startSec".into(),
                ));
            }
            prev_bar = Some(seg.start_bar);
            prev_sec = Some(seg.start_sec);
        }
    }
    Ok(())
}

fn validate_sections(sections: &[Section]) -> Result<()> {
    if sections.is_empty() {
        return Ok(());
    }
    if sections[0].start_bar != 0 {
        return Err(Error::InvalidProject(format!(
            "first section must start at bar 0 (got {})",
            sections[0].start_bar
        )));
    }
    let mut expected_bar = 0u32;
    for section in sections {
        if section.id.trim().is_empty() {
            return Err(Error::InvalidProject("section id must not be empty".into()));
        }
        if section.bar_count == 0 {
            return Err(Error::InvalidProject(format!(
                "section '{}' must have at least 1 bar",
                section.name
            )));
        }
        if section.start_bar != expected_bar {
            return Err(Error::InvalidProject(format!(
                "section '{}' starts at bar {}, expected contiguous bar {expected_bar}",
                section.name, section.start_bar
            )));
        }
        if ![0.5_f64, 1.0, 2.0].contains(&section.bars_per_line) {
            return Err(Error::InvalidProject(format!(
                "section '{}' has unsupported barsPerLine {}",
                section.name, section.bars_per_line
            )));
        }
        for timing in &section.timing {
            if !timing.start_sec.is_finite() || timing.start_sec < 0.0 {
                return Err(Error::InvalidProject(format!(
                    "section '{}' has invalid timing override at line {}",
                    section.name, timing.line
                )));
            }
        }
        expected_bar = section
            .start_bar
            .checked_add(section.bar_count)
            .ok_or_else(|| Error::InvalidProject("section bar range overflow".into()))?;
    }
    Ok(())
}

/// Serializes `project` into `.lwh` JSON bytes (`format: "lwh-project"`).
pub fn serialize_project_json(project: &Project) -> Result<Vec<u8>> {
    validate_project(project)?;
    let value = serde_json::to_value(project)
        .map_err(|e| Error::InvalidProject(format!("failed to serialize project: {e}")))?;
    let mut obj = match value {
        Value::Object(map) => map,
        _ => {
            return Err(Error::InvalidProject(
                "serialized project was not a JSON object".into(),
            ));
        }
    };
    let mut ordered = Map::with_capacity(obj.len() + 1);
    ordered.insert("format".into(), Value::String(PROJECT_FORMAT.into()));
    for (k, v) in std::mem::take(&mut obj) {
        ordered.insert(k, v);
    }
    serde_json::to_vec_pretty(&Value::Object(ordered))
        .map_err(|e| Error::InvalidProject(format!("failed to encode JSON: {e}")))
}

/// Parses, migrates (when needed) and validates a `.lwh` JSON file.
pub fn deserialize_project_json(bytes: &[u8]) -> Result<Project> {
    let migrated = deserialize_and_migrate_value(bytes, PROJECT_SCHEMA_VERSION, MIGRATIONS)?;
    let project: Project = serde_json::from_value(migrated)
        .map_err(|e| Error::InvalidProject(format!("invalid project data: {e}")))?;
    validate_project(&project)?;
    Ok(project)
}

/// Parses raw `.lwh` bytes, checks the `format` marker and `schemaVersion`, and
/// runs `steps` sequentially until `target_version` is reached.
pub fn deserialize_and_migrate_value(
    bytes: &[u8],
    target_version: u32,
    steps: &[MigrationStep],
) -> Result<Value> {
    let raw: Value = serde_json::from_slice(bytes)
        .map_err(|e| Error::InvalidProject(format!("not valid JSON: {e}")))?;
    let mut map = match raw {
        Value::Object(map) => map,
        _ => {
            return Err(Error::InvalidProject(
                "project file root must be a JSON object".into(),
            ));
        }
    };

    let format = map.get("format").and_then(Value::as_str);
    if format != Some(PROJECT_FORMAT) {
        return Err(Error::InvalidProject(format!(
            "missing or invalid format marker (expected \"{PROJECT_FORMAT}\")"
        )));
    }

    let version_u64 = map
        .get("schemaVersion")
        .and_then(Value::as_u64)
        .ok_or_else(|| {
            Error::InvalidProject("missing or invalid integer field `schemaVersion`".into())
        })?;
    let mut version = u32::try_from(version_u64)
        .map_err(|_| Error::InvalidProject("`schemaVersion` out of range".into()))?;
    if version == 0 {
        return Err(Error::InvalidProject(
            "`schemaVersion` must be at least 1".into(),
        ));
    }
    if version > target_version {
        return Err(Error::UnsupportedProjectVersion {
            found: version,
            max_supported: target_version,
        });
    }

    while version < target_version {
        let step = steps
            .iter()
            .find(|s| s.from_version == version)
            .ok_or_else(|| {
                Error::InvalidProject(format!(
                    "no migration path from schemaVersion {version} to {}",
                    version + 1
                ))
            })?;
        (step.migrate)(&mut map)?;
        version += 1;
        map.insert("schemaVersion".into(), Value::from(version));
    }

    Ok(Value::Object(map))
}

/// Computes a portable `/`-separated relative path from `project_dir` to
/// `audio_path` (returns `None` if the two paths live on different Windows
/// drives or cannot be made relative).
pub fn compute_relative_path(project_dir: &Path, audio_path: &Path) -> Option<String> {
    let from: Vec<Component<'_>> = project_dir.components().collect();
    let to: Vec<Component<'_>> = audio_path.components().collect();
    let common = from
        .iter()
        .zip(to.iter())
        .take_while(|(a, b)| a == b)
        .count();
    if common == 0 && (project_dir.is_absolute() || audio_path.is_absolute()) {
        return None;
    }
    let mut parts: Vec<String> = Vec::new();
    for comp in &from[common..] {
        match comp {
            Component::Normal(_) => parts.push("..".into()),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    for comp in &to[common..] {
        match comp {
            Component::Normal(seg) => parts.push(seg.to_string_lossy().into_owned()),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

/// Ordered candidate paths when resolving a project's backing audio (plan S09):
/// 1. relative path resolved from `project_dir` (if present),
/// 2. same folder as the project file + `audio.file_name`,
/// 3. stored absolute `audio.path`.
pub fn audio_search_candidates(project_dir: Option<&Path>, audio: &ProjectAudio) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(dir) = project_dir {
        if let Some(rel) = audio.relative_path.as_deref().filter(|s| !s.is_empty()) {
            let mut candidate = dir.to_path_buf();
            for segment in rel
                .split(['/', '\\'])
                .filter(|s| !s.is_empty() && *s != ".")
            {
                candidate.push(segment);
            }
            push_unique(&mut out, candidate);
        }
        if !audio.file_name.is_empty() {
            push_unique(&mut out, dir.join(&audio.file_name));
        }
    }
    if !audio.path.is_empty() {
        push_unique(&mut out, PathBuf::from(&audio.path));
    }
    out
}

fn push_unique(list: &mut Vec<PathBuf>, candidate: PathBuf) {
    if !list.iter().any(|existing| existing == &candidate) {
        list.push(candidate);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_project() -> Project {
        Project {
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
                tempo_segments: vec![],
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
            takes: Vec::new(),
            ui: None,
        }
    }

    #[test]
    fn project_json_round_trip() {
        let project = sample_project();
        let json = serde_json::to_value(&project).unwrap();
        assert_eq!(json["meta"]["songLanguage"], "en");
        assert!(json["meta"].get("mood").is_none());
        let parsed: Project = serde_json::from_value(json).unwrap();
        assert_eq!(parsed, project);
    }

    #[test]
    fn lwh_file_round_trip_includes_format_and_ui() {
        let mut project = sample_project();
        project.ui = Some(ProjectUiState {
            show_vocal_space: Some(true),
            follow_lyrics: Some(false),
            loop_range: Some(ProjectLoop {
                start_sec: 1.0,
                end_sec: 9.0,
                enabled: true,
            }),
            key: None,
            find_case_sensitive: Some(true),
            find_whole_word: Some(false),
            flow_target: Some(FlowTarget::Normal),
        });
        let bytes = serialize_project_json(&project).unwrap();
        let raw: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(raw["format"], PROJECT_FORMAT);
        assert_eq!(raw["schemaVersion"], 1);
        let loaded = deserialize_project_json(&bytes).unwrap();
        assert_eq!(loaded, project);
    }

    #[test]
    fn deserialize_rejects_wrong_format_and_future_version() {
        let mut raw: Value =
            serde_json::from_slice(&serialize_project_json(&sample_project()).unwrap()).unwrap();
        raw["format"] = Value::String("something-else".into());
        let err = deserialize_project_json(&serde_json::to_vec(&raw).unwrap()).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::InvalidProject);

        raw["format"] = Value::String(PROJECT_FORMAT.into());
        raw["schemaVersion"] = Value::from(99);
        let err = deserialize_project_json(&serde_json::to_vec(&raw).unwrap()).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::UnsupportedProjectVersion);
    }

    #[test]
    fn validate_rejects_non_contiguous_sections() {
        let mut project = sample_project();
        project.sections.push(Section {
            id: "sec-2".into(),
            kind: SectionKind::Hook,
            name: "Hook".into(),
            start_bar: 20, // gap after bar 16!
            bar_count: 8,
            bars_per_line: 1.0,
            lyrics: String::new(),
            timing: Vec::new(),
        });
        let err = serialize_project_json(&project).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::InvalidProject);
    }

    #[test]
    fn validate_rejects_non_monotonic_segment_start_sec() {
        // Rust grid lookups follow the stored segment order while the
        // frontend sorts by startBar, so start times that do not grow in
        // stored order make both sides disagree (pathological grids only:
        // fitted gaps/overlaps keep startSec increasing and stay valid).
        fn project_with_segments(segments: Vec<TempoSegment>) -> Project {
            let mut project = sample_project();
            project.grid = Some(Grid {
                bpm: 120.0,
                beats_per_bar: 4,
                beat_unit: 4,
                first_downbeat_sec: 0.5,
                source: GridSource::Manual,
                locked: false,
                tempo_segments: segments,
            });
            project
        }

        let decreasing = project_with_segments(vec![
            TempoSegment {
                start_bar: 0,
                bpm: 120.0,
                start_sec: 8.5,
            },
            TempoSegment {
                start_bar: 4,
                bpm: 90.0,
                start_sec: 0.5,
            },
        ]);
        let err = serialize_project_json(&decreasing).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::InvalidProject);
        assert!(
            err.to_string().contains("strictly increasing startSec"),
            "unexpected error: {err}"
        );

        let equal = project_with_segments(vec![
            TempoSegment {
                start_bar: 0,
                bpm: 120.0,
                start_sec: 0.5,
            },
            TempoSegment {
                start_bar: 4,
                bpm: 90.0,
                start_sec: 0.5,
            },
        ]);
        let err = serialize_project_json(&equal).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::InvalidProject);
        assert!(err.to_string().contains("strictly increasing startSec"));

        // Fitted phases (S06c): segment 1 starts late (gap) or early
        // (overlap) but still after segment 0, so the grid stays valid.
        for next_start in [17.0_f64, 16.2] {
            let fitted = project_with_segments(vec![
                TempoSegment {
                    start_bar: 0,
                    bpm: 120.0,
                    start_sec: 0.5,
                },
                TempoSegment {
                    start_bar: 8,
                    bpm: 60.0,
                    start_sec: next_start,
                },
            ]);
            assert!(serialize_project_json(&fitted).is_ok());
        }
    }

    #[test]
    fn migration_framework_upgrades_v1_to_v2() {
        fn migrate_v1_to_v2(map: &mut Map<String, Value>) -> Result<()> {
            map.entry("migratedFromV1")
                .or_insert_with(|| Value::Bool(true));
            Ok(())
        }

        let steps = [MigrationStep {
            from_version: 1,
            migrate: migrate_v1_to_v2,
        }];
        let bytes = serialize_project_json(&sample_project()).unwrap();
        let upgraded = deserialize_and_migrate_value(&bytes, 2, &steps).unwrap();
        assert_eq!(upgraded["schemaVersion"], 2);
        assert_eq!(upgraded["migratedFromV1"], true);
    }

    #[test]
    fn relative_path_and_search_candidates_prefer_portable_locations() {
        let proj_dir = Path::new("/studio/songs/midnight");
        let audio_path = Path::new("/studio/beats/midnight.mp3");
        assert_eq!(
            compute_relative_path(proj_dir, audio_path).as_deref(),
            Some("../../beats/midnight.mp3")
        );
        let audio = ProjectAudio {
            path: "/old/location/midnight.mp3".into(),
            relative_path: Some("../../beats/midnight.mp3".into()),
            file_name: "midnight.mp3".into(),
            hash: "blake3:abc".into(),
            duration_sec: 100.0,
            sample_rate: 44_100,
            channels: 2,
        };
        let candidates = audio_search_candidates(Some(proj_dir), &audio);
        assert_eq!(
            candidates,
            vec![
                proj_dir.join("../../beats/midnight.mp3"),
                proj_dir.join("midnight.mp3"),
                PathBuf::from("/old/location/midnight.mp3"),
            ]
        );
    }

    fn grid_with_segments() -> Grid {
        // 4/4: bars 0..8 at 120 BPM (2 s/bar) from 0.5 s, then 60 BPM (4 s/bar).
        Grid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.5,
            source: GridSource::Analysis,
            locked: false,
            tempo_segments: vec![
                TempoSegment {
                    start_bar: 0,
                    bpm: 120.0,
                    start_sec: 0.5,
                },
                TempoSegment {
                    start_bar: 8,
                    bpm: 60.0,
                    start_sec: 16.5,
                },
            ],
        }
    }

    #[test]
    fn grid_piecewise_bar_and_beat_times() {
        let grid = grid_with_segments();
        assert!((grid.bar_start_sec(0) - 0.5).abs() < 1e-9);
        assert!((grid.bar_start_sec(7) - 14.5).abs() < 1e-9);
        assert!((grid.bar_start_sec(8) - 16.5).abs() < 1e-9);
        assert!((grid.bar_start_sec(9) - 20.5).abs() < 1e-9);
        // Backwards extrapolation into the pre-roll uses segment 0.
        assert!((grid.bar_start_sec(-1) + 1.5).abs() < 1e-9);
        // Beat 32 = bar 8 beat 1; beat 35 = bar 8 beat 4 (1 s at 60 BPM).
        assert!((grid.beat_time_sec(32) - 16.5).abs() < 1e-9);
        assert!((grid.beat_time_sec(35) - 19.5).abs() < 1e-9);
        // Seconds -> bar/beat round trips on both sides of the change.
        assert_eq!(grid.bar_index_at_sec(15.0), 7);
        assert_eq!(grid.bar_index_at_sec(16.5), 8);
        assert_eq!(grid.bar_index_at_sec(20.4), 8);
        assert_eq!(grid.beat_index_at_sec(19.5), 35);
        assert_eq!(grid.beat_index_at_sec(0.4), -1);
        let starts = grid.bar_start_times(21.0);
        assert_eq!(starts.len(), 11); // bars 0..10 (20.5 < 21 ≤ 24.5)
        assert!((starts[10] - 24.5).abs() < 1e-9);
    }

    #[test]
    fn bar_index_stays_inside_its_bar_across_segment_gaps() {
        // S06c regression: segment 0 bar lines end at 16.5 s, but segment 1
        // was fitted to start at 17.0 s. Positions in the gap belong to the
        // stretched bar 7, never to bar 8 (which starts later).
        let mut grid = grid_with_segments();
        grid.tempo_segments[1].start_sec = 17.0;
        assert_eq!(grid.bar_index_at_sec(16.7), 7);
        assert!(grid.bar_start_sec(7) <= 16.7 && 16.7 < grid.bar_start_sec(8));
        assert_eq!(grid.bar_index_at_sec(17.0), 8);
        // Overlap: segment 1 starts early (16.2 s) and takes over there.
        grid.tempo_segments[1].start_sec = 16.2;
        assert_eq!(grid.bar_index_at_sec(16.1), 7);
        assert_eq!(grid.bar_index_at_sec(16.3), 8);
    }

    #[test]
    fn beat_times_subdivide_stretched_and_truncated_bars() {
        // S06c: segment 1 fitted 0.5 s late stretches bar 7 (14.5..17.0 s);
        // beats inside it must follow the actual span, not the nominal
        // 2 s bar (matching `bar_position_sec` and the frontend engine).
        let mut grid = grid_with_segments();
        grid.tempo_segments[1].start_sec = 17.0;
        assert!((grid.beat_time_sec(29) - 15.125).abs() < 1e-9);
        assert_eq!(grid.beat_index_at_sec(16.1), 30);
        // Fitted early instead: bar 7 is truncated to 14.5..16.2 s.
        grid.tempo_segments[1].start_sec = 16.2;
        assert!((grid.beat_time_sec(29) - 14.925).abs() < 1e-9);
        assert_eq!(grid.beat_index_at_sec(15.0), 29);
    }

    #[test]
    fn grid_without_segments_is_constant() {
        let grid = Grid {
            bpm: 92.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.5,
            source: GridSource::Manual,
            locked: false,
            tempo_segments: vec![],
        };
        let bar = 4.0 * 60.0 / 92.0;
        assert!((grid.bar_start_sec(10) - (0.5 + 10.0 * bar)).abs() < 1e-9);
        assert_eq!(grid.bar_index_at_sec(0.5 + 10.0 * bar + 0.01), 10);
        assert_eq!(grid.segments().len(), 1);
    }

    fn constant_grid(bpm: f64, beats_per_bar: u32, first_downbeat_sec: f64) -> Grid {
        Grid {
            bpm,
            beats_per_bar,
            beat_unit: 4,
            first_downbeat_sec,
            source: GridSource::Manual,
            locked: false,
            tempo_segments: vec![],
        }
    }

    #[test]
    fn exact_bar_and_beat_lines_round_trip_ts_regressions() {
        // Mirrors grid-math.test.ts: quotients at these lines land a few ulp
        // below the integer, so a plain floor reports the previous bar/beat.
        for &(bpm, beats_per_bar, first, bar) in &[
            (30.0, 2, 0.37, 2i64),
            (33.0, 2, 0.0, 333),
            (33.0, 2, 0.0, 1000),
        ] {
            let grid = constant_grid(bpm, beats_per_bar, first);
            let at = grid.bar_start_sec(bar);
            assert_eq!(
                grid.bar_index_at_sec(at),
                bar,
                "bar line: bpm={bpm} beats_per_bar={beats_per_bar} first={first} bar={bar} at={at:?}"
            );
            assert_eq!(grid.beat_index_at_sec(at), bar * i64::from(beats_per_bar));
        }
        let odd = constant_grid(31.0, 2, 0.0);
        assert_eq!(odd.beat_index_at_sec(odd.beat_time_sec(15)), 15);
    }

    #[test]
    fn exact_bar_and_beat_lines_round_trip_sweep() {
        // Deterministic sweep mirroring the TS property test ranges
        // (BPM 30..320, meters 2,3,4,5,6,7,12, offsets 0..2, bars to 2000).
        let bars = [0i64, 1, 2, 3, 17, 333, 1000, 2000];
        let mut bpm_x100 = 3000u32;
        while bpm_x100 <= 32000 {
            let bpm = f64::from(bpm_x100) / 100.0;
            for &beats_per_bar in &[2u32, 3, 4, 5, 6, 7, 12] {
                for &first in &[0.0f64, 0.37, 0.5, 1.13, 1.99] {
                    let grid = constant_grid(bpm, beats_per_bar, first);
                    for &bar in &bars {
                        let at = grid.bar_start_sec(bar);
                        assert_eq!(
                            grid.bar_index_at_sec(at),
                            bar,
                            "bar: bpm={bpm} beats={beats_per_bar} first={first} bar={bar}"
                        );
                        let beat_in_bar = (bar * 7 + 3).rem_euclid(i64::from(beats_per_bar));
                        let beat = bar * i64::from(beats_per_bar) + beat_in_bar;
                        assert_eq!(
                            grid.beat_index_at_sec(grid.beat_time_sec(beat)),
                            beat,
                            "beat: bpm={bpm} beats={beats_per_bar} first={first} beat={beat}"
                        );
                    }
                }
            }
            bpm_x100 += 37;
        }
    }

    #[test]
    fn just_before_a_line_stays_in_the_previous_bar_and_beat() {
        // The line epsilon is dimensionless (~1e-9 bars); a position a
        // clearly visible fraction of a bar before the line must not be
        // pulled across it.
        let grid = constant_grid(30.0, 2, 0.37);
        let bar_dur = grid.bar_duration_for_bpm(grid.bpm);
        let at = grid.bar_start_sec(2);
        assert_eq!(grid.bar_index_at_sec(at - bar_dur * 0.001), 1);
        assert_eq!(grid.beat_index_at_sec(at - bar_dur * 0.001), 3);
        let beat_at = grid.beat_time_sec(5);
        assert_eq!(grid.beat_index_at_sec(beat_at - bar_dur * 0.001), 4);
    }

    #[test]
    fn bar_index_at_sec_with_infinite_segment_bpm_returns_segment_start_bar() {
        // BPM = infinity makes the bar duration zero (only reachable with
        // an out-of-contract infinite tempo): like the frontend
        // (`barIndexAtSec`), the position stays at the governing segment's
        // first bar instead of jumping back to bar 0.
        let mut grid = grid_with_segments();
        grid.tempo_segments[1].bpm = f64::INFINITY;
        assert_eq!(grid.bar_index_at_sec(15.0), 7);
        assert_eq!(grid.bar_index_at_sec(20.0), 8);
        let constant = constant_grid(f64::INFINITY, 4, 0.5);
        assert_eq!(constant.bar_index_at_sec(10.0), 0);
    }

    #[test]
    fn bar_start_sec_beyond_u32_max_uses_last_segment() {
        // Bars beyond u32::MAX (the i64 end of a section near the limit)
        // must keep the last segment's tempo instead of truncating the
        // lookup bar via `bar as u32` and landing in an early segment.
        let grid = grid_with_segments();
        let beyond = i64::from(u32::MAX) + 2;
        let expected = 16.5 + (beyond - 8) as f64 * grid.bar_duration_for_bpm(60.0);
        let actual = grid.bar_start_sec(beyond);
        assert!(
            (actual - expected).abs() < 1e-3,
            "bar_start_sec({beyond}) was {actual}, expected {expected}"
        );
    }

    #[test]
    fn bar_and_beat_index_at_infinite_sec_saturate_without_panicking() {
        // Out-of-contract input: the float->int cast saturates to i64::MAX,
        // so adding the segment start bar must saturate instead of overflow.
        let segmented = grid_with_segments();
        assert_eq!(segmented.bar_index_at_sec(f64::INFINITY), i64::MAX);
        let constant = constant_grid(120.0, 4, 0.5);
        assert_eq!(constant.bar_index_at_sec(f64::INFINITY), i64::MAX);
        assert_eq!(constant.bar_index_at_sec(f64::NEG_INFINITY), i64::MIN);
        assert_eq!(constant.beat_index_at_sec(f64::INFINITY), i64::MAX);
    }

    fn sample_take() -> Take {
        Take {
            id: "take-1".into(),
            name: "Take 1".into(),
            file_name: "take-01.wav".into(),
            start_sec: 2.5,
            duration_sec: 8.0,
            sample_rate: 48_000,
            channels: 1,
            created_at: "2026-12-10T12:00:00Z".into(),
            muted: false,
            solo: false,
            volume: 0.8,
            offset_ms: -12,
        }
    }

    #[test]
    fn project_with_takes_round_trips_and_validates() {
        let mut project = sample_project();
        project.takes = vec![sample_take()];
        validate_project(&project).unwrap();
        let bytes = serialize_project_json(&project).unwrap();
        let parsed = deserialize_project_json(&bytes).unwrap();
        assert_eq!(parsed.takes, project.takes);
    }

    #[test]
    fn project_without_takes_stays_compatible() {
        // Files written before S13 have no `takes` field and must still load.
        let project = sample_project();
        let bytes = serialize_project_json(&project).unwrap();
        let text = String::from_utf8(bytes).unwrap();
        assert!(!text.contains("\"takes\""));
        let parsed = deserialize_project_json(text.as_bytes()).unwrap();
        assert!(parsed.takes.is_empty());
    }

    #[test]
    fn invalid_takes_are_rejected() {
        let mut project = sample_project();
        // Path traversal in the file name.
        let mut bad = sample_take();
        bad.file_name = "../escape.wav".into();
        project.takes = vec![bad];
        assert!(validate_project(&project).is_err());
        // Duplicate file names (case-insensitive).
        let mut dup = sample_take();
        dup.id = "take-2".into();
        dup.file_name = "TAKE-01.WAV".into();
        project.takes = vec![sample_take(), dup];
        assert!(validate_project(&project).is_err());
        // Volume out of range.
        let mut loud = sample_take();
        loud.volume = 1.5;
        project.takes = vec![loud];
        assert!(validate_project(&project).is_err());
    }

    #[test]
    fn takes_dir_sits_next_to_the_project_file() {
        let dir = takes_dir_for_project_file(Path::new("/songs/night.lwh")).unwrap();
        assert_eq!(dir, PathBuf::from("/songs/night.takes"));
        assert!(takes_dir_for_project_file(Path::new("/songs/..")).is_none());
    }
}
