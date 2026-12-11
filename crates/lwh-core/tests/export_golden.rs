//! Golden-file tests for TXT, Markdown and LRC exports (plan D22, S09).

use lwh_core::export::{
    LrcExportOptions, MarkdownExportOptions, TxtExportOptions, export_lrc, export_markdown,
    export_txt,
};
use lwh_core::project::{
    Grid, GridSource, LineTiming, PROJECT_SCHEMA_VERSION, Project, ProjectAudio, ProjectMeta,
    Section, SectionKind, SongLanguage,
};

fn golden_project() -> Project {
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
        orphaned_lyrics: vec![],
        takes: vec![],
        ui: None,
    }
}

fn normalize_lf(s: &str) -> String {
    s.replace("\r\n", "\n")
}

#[test]
fn txt_export_matches_golden_file() {
    let actual = export_txt(
        &golden_project(),
        &TxtExportOptions {
            include_metadata: true,
            include_empty_sections: true,
            include_syllable_counts: false,
            key_label: Some("A minor".into()),
        },
    );
    assert_eq!(
        actual,
        normalize_lf(include_str!("fixtures/export/neon_rain.txt.golden"))
    );
}

#[test]
fn markdown_export_matches_golden_file() {
    let actual = export_markdown(
        &golden_project(),
        &MarkdownExportOptions {
            include_metadata: true,
            include_bar_counts: true,
            include_empty_sections: true,
            include_syllable_counts: false,
            key_label: Some("A minor".into()),
            bars_unit_one: "bar".into(),
            bars_unit_other: "bars".into(),
        },
    );
    assert_eq!(
        actual,
        normalize_lf(include_str!("fixtures/export/neon_rain.md.golden"))
    );
}

#[test]
fn lrc_export_matches_golden_files() {
    let project = golden_project();
    let plain = export_lrc(
        &project,
        &LrcExportOptions {
            include_rests: false,
            enhanced: false,
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    assert_eq!(
        plain,
        normalize_lf(include_str!("fixtures/export/neon_rain.lrc.golden"))
    );

    let enhanced = export_lrc(
        &project,
        &LrcExportOptions {
            include_rests: true,
            enhanced: true,
            app_version: "0.1.0".into(),
        },
    )
    .unwrap();
    assert_eq!(
        enhanced,
        normalize_lf(include_str!(
            "fixtures/export/neon_rain_enhanced.lrc.golden"
        ))
    );
}
