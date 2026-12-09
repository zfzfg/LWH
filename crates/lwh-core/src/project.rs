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
        let segments = self.segments();
        let mut best: Option<&TempoSegment> = None;
        for seg in &segments {
            if seg.start_bar <= bar {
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
        let seg = self.segment_at_bar(bar as u32);
        let dur = self.bar_duration_for_bpm(seg.bpm);
        seg.start_sec + (bar as f64 - f64::from(seg.start_bar)) * dur
    }

    /// Time of global 0-based beat `beat_index` (0 = first downbeat's beat 1).
    pub fn beat_time_sec(&self, beat_index: i64) -> f64 {
        let per_bar = i64::from(self.beats_per_bar.max(1));
        let bar = beat_index.div_euclid(per_bar);
        let in_bar = beat_index.rem_euclid(per_bar);
        let seg = self.segment_at_bar(bar.max(0) as u32);
        let unit = 60.0 / seg.bpm.max(1e-9);
        self.bar_start_sec(bar) + in_bar as f64 * unit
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
            return 0;
        }
        let rel = (sec - seg.start_sec) / dur;
        #[allow(clippy::cast_possible_truncation)]
        let bars_in = rel.floor() as i64;
        let bar = i64::from(seg.start_bar) + bars_in;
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
        let seg = self.segment_at_bar(bar.max(0) as u32);
        let unit = 60.0 / seg.bpm.max(1e-9);
        if unit <= 0.0 {
            return bar * i64::from(self.beats_per_bar.max(1));
        }
        let in_bar = ((sec - self.bar_start_sec(bar)) / unit).floor() as i64;
        let in_bar = in_bar.clamp(0, i64::from(self.beats_per_bar.max(1)) - 1);
        bar * i64::from(self.beats_per_bar.max(1)) + in_bar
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
        };
        let json = serde_json::to_value(&project).unwrap();
        assert_eq!(json["meta"]["songLanguage"], "en");
        assert!(json["meta"].get("mood").is_none());
        let parsed: Project = serde_json::from_value(json).unwrap();
        assert_eq!(parsed, project);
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
}
