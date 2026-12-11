//! Text exports (TXT, Markdown, LRC) with golden-file tests (plan D22, S09).

use crate::phonetics::{PhoneticBackend, engine};
use crate::project::{Grid, Project};
use crate::timing::{build_timing_map, timed_words_for_line};
use crate::{Error, Result};

/// Options controlling plain-text (`.txt`) export.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TxtExportOptions {
    /// Include artist, BPM, time signature and optional key below the title.
    pub include_metadata: bool,
    /// Include sections that contain no lyrics yet.
    pub include_empty_sections: bool,
    /// Append each non-empty lyric line's syllable count (` (N)`).
    pub include_syllable_counts: bool,
    /// Pre-formatted musical key label (e.g. `"A minor"` / `"a-Moll"`).
    pub key_label: Option<String>,
}

impl Default for TxtExportOptions {
    fn default() -> Self {
        Self {
            include_metadata: true,
            include_empty_sections: true,
            include_syllable_counts: false,
            key_label: None,
        }
    }
}

/// Options controlling Markdown (`.md`) export.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownExportOptions {
    /// Include artist, BPM, time signature and optional key below the title.
    pub include_metadata: bool,
    /// Append the section's bar count (`## Verse 1 · 16 bars`).
    pub include_bar_counts: bool,
    /// Include sections that contain no lyrics yet.
    pub include_empty_sections: bool,
    /// Append each non-empty lyric line's syllable count (` (N)`), before any
    /// hard-break trailing spaces.
    pub include_syllable_counts: bool,
    /// Pre-formatted musical key label.
    pub key_label: Option<String>,
    /// Singular bar label for `bar_count == 1`.
    pub bars_unit_one: String,
    /// Plural bar label for `bar_count != 1`.
    pub bars_unit_other: String,
}

impl Default for MarkdownExportOptions {
    fn default() -> Self {
        Self {
            include_metadata: true,
            include_bar_counts: true,
            include_empty_sections: true,
            include_syllable_counts: false,
            key_label: None,
            bars_unit_one: "bar".into(),
            bars_unit_other: "bars".into(),
        }
    }
}

/// Options controlling synchronized LRC (`.lrc`) export.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LrcExportOptions {
    /// Emit empty timed tags (`[mm:ss.xx]`) for rest bars (blank lines).
    pub include_rests: bool,
    /// Emit Enhanced LRC with per-word `<mm:ss.xx>` timestamps.
    pub enhanced: bool,
    /// Application version written to the `[ve:]` tag.
    pub app_version: String,
}

impl Default for LrcExportOptions {
    fn default() -> Self {
        Self {
            include_rests: false,
            enhanced: false,
            app_version: crate::VERSION.into(),
        }
    }
}

/// Formats `bpm` cleanly without trailing zeroes (e.g. `92`, `92.5`, `92.75`).
fn format_bpm_number(bpm: f64) -> String {
    let rounded = (bpm * 100.0).round() / 100.0;
    if (rounded - rounded.round()).abs() < 1e-6 {
        format!("{:.0}", rounded.round())
    } else {
        let s = format!("{rounded:.2}");
        s.trim_end_matches('0').trim_end_matches('.').to_owned()
    }
}

/// Formats grid tempo and time signature (supporting variable tempo maps).
pub fn format_grid_summary(grid: &Grid) -> String {
    let segments = grid.segments();
    let mut min_bpm = f64::INFINITY;
    let mut max_bpm = f64::NEG_INFINITY;
    for seg in &segments {
        min_bpm = min_bpm.min(seg.bpm);
        max_bpm = max_bpm.max(seg.bpm);
    }
    let min_str = format_bpm_number(min_bpm);
    let max_str = format_bpm_number(max_bpm);
    let bpm_part = if segments.len() > 1 && min_str != max_str {
        format!("{min_str}–{max_str} BPM")
    } else {
        format!("{min_str} BPM")
    };
    format!("{bpm_part} · {}/{}", grid.beats_per_bar, grid.beat_unit)
}

fn metadata_line(project: &Project, key_label: Option<&str>) -> Option<String> {
    let mut parts: Vec<String> = Vec::new();
    if let Some(artist) = project
        .meta
        .artist
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        parts.push(artist.to_owned());
    }
    if let Some(grid) = &project.grid {
        parts.push(format_grid_summary(grid));
    }
    if let Some(key) = key_label.map(str::trim).filter(|s| !s.is_empty()) {
        parts.push(key.to_owned());
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(" · "))
    }
}

/// Syllable total of one lyric line, summed like `timed_words_for_line` weights.
fn line_syllable_count(project: &Project, line: &str) -> u32 {
    engine()
        .analyze_line(project.meta.song_language, line)
        .words
        .iter()
        .map(|w| w.syllables.max(1))
        .sum()
}

/// Exports `project` as plain text (`.txt`) with `[Section]` headings.
pub fn export_txt(project: &Project, options: &TxtExportOptions) -> String {
    let mut out = String::new();
    out.push_str(project.meta.title.trim());
    out.push('\n');

    if options.include_metadata
        && let Some(meta) = metadata_line(project, options.key_label.as_deref())
    {
        out.push_str(&meta);
        out.push('\n');
    }

    for section in &project.sections {
        if !options.include_empty_sections && section.lyrics.trim().is_empty() {
            continue;
        }
        out.push('\n');
        out.push('[');
        out.push_str(section.name.trim());
        out.push_str("]\n");
        if !section.lyrics.is_empty() {
            for line in section.lyrics.split('\n') {
                let trimmed = line.trim_end();
                out.push_str(trimmed);
                if options.include_syllable_counts && !line.trim().is_empty() {
                    out.push_str(&format!(" ({})", line_syllable_count(project, line)));
                }
                out.push('\n');
            }
        }
    }

    out
}

/// Exports `project` as Markdown (`.md`) with `# Title`, `## Section` headings
/// and hard line breaks (`  `) between consecutive lyric lines.
pub fn export_markdown(project: &Project, options: &MarkdownExportOptions) -> String {
    let mut out = String::new();
    out.push_str("# ");
    out.push_str(project.meta.title.trim());
    out.push('\n');

    if options.include_metadata
        && let Some(meta) = metadata_line(project, options.key_label.as_deref())
    {
        out.push('\n');
        out.push_str(&meta);
        out.push('\n');
    }

    for section in &project.sections {
        if !options.include_empty_sections && section.lyrics.trim().is_empty() {
            continue;
        }
        out.push('\n');
        out.push_str("## ");
        out.push_str(section.name.trim());
        if options.include_bar_counts {
            let unit = if section.bar_count == 1 {
                &options.bars_unit_one
            } else {
                &options.bars_unit_other
            };
            out.push_str(&format!(" · {} {unit}", section.bar_count));
        }
        out.push('\n');

        if !section.lyrics.is_empty() {
            out.push('\n');
            let lines: Vec<&str> = section.lyrics.split('\n').collect();
            for (idx, line) in lines.iter().enumerate() {
                let trimmed = line.trim_end();
                if trimmed.is_empty() {
                    out.push('\n');
                } else {
                    out.push_str(trimmed);
                    if options.include_syllable_counts {
                        out.push_str(&format!(" ({})", line_syllable_count(project, line)));
                    }
                    let next_non_empty = lines.get(idx + 1).is_some_and(|n| !n.trim().is_empty());
                    if next_non_empty {
                        out.push_str("  ");
                    }
                    out.push('\n');
                }
            }
        }
    }

    out
}

/// Formats seconds as `[mm:ss.xx]` centiseconds, handling `.996 -> +1 s` carry.
pub fn format_lrc_timestamp(sec: f64) -> String {
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let total_cs = (sec.max(0.0) * 100.0).round() as u64;
    let mins = total_cs / 6000;
    let secs = (total_cs % 6000) / 100;
    let cs = total_cs % 100;
    format!("[{mins:02}:{secs:02}.{cs:02}]")
}

/// Formats seconds as `<mm:ss.xx>` for Enhanced LRC word tags.
pub fn format_enhanced_lrc_word_timestamp(sec: f64) -> String {
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let total_cs = (sec.max(0.0) * 100.0).round() as u64;
    let mins = total_cs / 6000;
    let secs = (total_cs % 6000) / 100;
    let cs = total_cs % 100;
    format!("<{mins:02}:{secs:02}.{cs:02}>")
}

fn format_lrc_length(sec: f64) -> String {
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let total_s = sec.max(0.0).round() as u64;
    format!("{:02}:{:02}", total_s / 60, total_s % 60)
}

fn sanitize_lrc_tag(text: &str) -> String {
    text.replace(['\r', '\n'], " ")
        .replace(['[', ']'], "")
        .trim()
        .to_owned()
}

/// Exports `project` as synchronized `.lrc` (optionally with rest-bar timestamps
/// and Enhanced LRC per-word `<mm:ss.xx>` tags).
pub fn export_lrc(project: &Project, options: &LrcExportOptions) -> Result<String> {
    let grid = project
        .grid
        .as_ref()
        .ok_or_else(|| Error::InvalidArgument("LRC export requires a beat grid".into()))?;

    let mut out = String::new();
    out.push_str(&format!("[ti:{}]\n", sanitize_lrc_tag(&project.meta.title)));
    if let Some(artist) = project
        .meta
        .artist
        .as_deref()
        .map(sanitize_lrc_tag)
        .filter(|s| !s.is_empty())
    {
        out.push_str(&format!("[ar:{artist}]\n"));
    }
    out.push_str(&format!(
        "[length:{}]\n",
        format_lrc_length(project.audio.duration_sec)
    ));
    out.push_str("[re:LWH]\n");
    out.push_str(&format!(
        "[ve:{}]\n",
        sanitize_lrc_tag(&options.app_version)
    ));

    let lines = build_timing_map(grid, &project.sections);
    let mut emitted_body = false;

    for line in &lines {
        if line.rest {
            if !options.include_rests {
                continue;
            }
            if !emitted_body {
                out.push('\n');
                emitted_body = true;
            }
            out.push_str(&format_lrc_timestamp(line.start_sec));
            out.push('\n');
            continue;
        }

        if !emitted_body {
            out.push('\n');
            emitted_body = true;
        }
        let line_tag = format_lrc_timestamp(line.start_sec);
        if options.enhanced {
            let words = timed_words_for_line(line, project.meta.song_language);
            if words.is_empty() {
                out.push_str(&format!("{line_tag} {}\n", line.text.trim()));
            } else {
                let word_parts: Vec<String> = words
                    .iter()
                    .map(|w| {
                        format!(
                            "{}{}",
                            format_enhanced_lrc_word_timestamp(w.start_sec),
                            w.text
                        )
                    })
                    .collect();
                out.push_str(&format!("{line_tag} {}\n", word_parts.join(" ")));
            }
        } else {
            out.push_str(&format!("{line_tag} {}\n", line.text.trim()));
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{
        GridSource, LineTiming, OrphanedLyric, PROJECT_SCHEMA_VERSION, ProjectAudio, ProjectMeta,
        Section, SectionKind, SongLanguage, TempoSegment,
    };

    fn fixture_project() -> Project {
        Project {
            schema_version: PROJECT_SCHEMA_VERSION,
            id: "00000000-0000-0000-0000-000000000009".into(),
            meta: ProjectMeta {
                title: "Neon Rain".into(),
                artist: Some("LWH Demo".into()),
                song_language: SongLanguage::En,
                mood: None,
                theme: None,
                keywords: vec![],
                created_at: "2026-12-10T00:00:00Z".into(),
                modified_at: "2026-12-10T00:00:00Z".into(),
            },
            audio: ProjectAudio {
                path: "beat.mp3".into(),
                relative_path: None,
                file_name: "beat.mp3".into(),
                hash: "blake3:0000".into(),
                duration_sec: 125.0,
                sample_rate: 44_100,
                channels: 2,
            },
            grid: Some(Grid {
                bpm: 120.0,
                beats_per_bar: 4,
                beat_unit: 4,
                first_downbeat_sec: 0.5,
                source: GridSource::Manual,
                locked: false,
                tempo_segments: vec![],
            }),
            sections: vec![
                Section {
                    id: "intro".into(),
                    kind: SectionKind::Intro,
                    name: "Intro".into(),
                    start_bar: 0,
                    bar_count: 2,
                    bars_per_line: 1.0,
                    lyrics: String::new(),
                    timing: vec![],
                },
                Section {
                    id: "verse-1".into(),
                    kind: SectionKind::Verse,
                    name: "Verse 1".into(),
                    start_bar: 2,
                    bar_count: 4,
                    bars_per_line: 1.0,
                    lyrics: "First line in the rain\n\nThird line with timing".into(),
                    timing: vec![LineTiming {
                        line: 2,
                        start_sec: 9.25,
                    }],
                },
            ],
            notes: String::new(),
            orphaned_lyrics: Vec::<OrphanedLyric>::new(),
            takes: Vec::new(),
            ui: None,
        }
    }

    #[test]
    fn txt_export_appends_syllable_counts_to_non_empty_lines() {
        let mut proj = fixture_project();
        proj.sections[1].lyrics = "First line in the rain\n   \nThird line with timing".into();
        let txt = export_txt(
            &proj,
            &TxtExportOptions {
                include_metadata: false,
                include_empty_sections: true,
                include_syllable_counts: true,
                key_label: None,
            },
        );
        assert!(txt.contains("First line in the rain (5)\n"), "{txt}");
        assert!(txt.contains("\n\nThird line with timing (5)\n"), "{txt}");
        assert!(!txt.contains("(0)"), "{txt}");
    }

    #[test]
    fn markdown_export_puts_syllable_counts_before_hard_breaks() {
        let mut proj = fixture_project();
        proj.sections[1].lyrics =
            "First line in the rain\nThird line with timing\n\nFirst line in the rain".into();
        let md = export_markdown(
            &proj,
            &MarkdownExportOptions {
                include_metadata: false,
                include_bar_counts: true,
                include_empty_sections: true,
                include_syllable_counts: true,
                key_label: None,
                bars_unit_one: "bar".into(),
                bars_unit_other: "bars".into(),
            },
        );
        assert!(
            md.contains("First line in the rain (5)  \nThird line with timing (5)\n\n"),
            "{md}"
        );
        assert!(md.contains("\nFirst line in the rain (5)\n"), "{md}");
        assert!(!md.contains("(0)"), "{md}");
    }

    #[test]
    fn txt_export_counts_a_german_fixture_line() {
        let mut proj = fixture_project();
        proj.meta.song_language = SongLanguage::De;
        proj.sections[1].lyrics = "Und die Nacht ist lang".into();
        let txt = export_txt(
            &proj,
            &TxtExportOptions {
                include_metadata: false,
                include_empty_sections: true,
                include_syllable_counts: true,
                key_label: None,
            },
        );
        assert!(txt.contains("Und die Nacht ist lang (5)\n"), "{txt}");
    }

    #[test]
    fn formats_timestamps_with_centisecond_carry() {
        assert_eq!(format_lrc_timestamp(0.0), "[00:00.00]");
        assert_eq!(format_lrc_timestamp(59.996), "[01:00.00]");
        assert_eq!(format_enhanced_lrc_word_timestamp(12.345), "<00:12.35>");
    }

    #[test]
    fn formats_variable_tempo_grid_summary() {
        let mut proj = fixture_project();
        let grid = proj.grid.as_mut().unwrap();
        grid.tempo_segments = vec![
            TempoSegment {
                start_bar: 0,
                bpm: 102.0,
                start_sec: 0.5,
            },
            TempoSegment {
                start_bar: 4,
                bpm: 86.0,
                start_sec: 9.9,
            },
        ];
        assert_eq!(format_grid_summary(grid), "86–102 BPM · 4/4");
    }

    #[test]
    fn lrc_requires_a_grid() {
        let mut proj = fixture_project();
        proj.grid = None;
        let err = export_lrc(&proj, &LrcExportOptions::default()).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::InvalidArgument);
    }

    #[test]
    fn lrc_handles_rests_and_enhanced_word_tags() {
        let proj = fixture_project();
        let plain = export_lrc(
            &proj,
            &LrcExportOptions {
                include_rests: false,
                enhanced: false,
                app_version: "0.1.0".into(),
            },
        )
        .unwrap();
        assert!(plain.contains("[ti:Neon Rain]"));
        assert!(plain.contains("[ar:LWH Demo]"));
        assert!(plain.contains("[length:02:05]"));
        assert!(plain.contains("[00:04.50] First line in the rain"));
        assert!(!plain.contains("[00:06.50]"));
        assert!(plain.contains("[00:09.25] Third line with timing"));

        let with_rests = export_lrc(
            &proj,
            &LrcExportOptions {
                include_rests: true,
                enhanced: true,
                app_version: "0.1.0".into(),
            },
        )
        .unwrap();
        assert!(with_rests.contains("\n[00:06.50]\n"));
        assert!(with_rests.contains("[00:04.50] <00:04.50>First "));
    }
}
