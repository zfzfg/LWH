//! Text & binary file export commands (plan D22, S09).

use std::path::PathBuf;

use lwh_core::export::{
    LrcExportOptions, MarkdownExportOptions, TxtExportOptions, export_lrc, export_markdown,
    export_txt,
};
use lwh_core::project::Project;
use serde::Deserialize;
use specta::Type;
use tauri::AppHandle;

use crate::error::CommandError;

/// Supported text-based export formats generated in `lwh-core`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ExportTextFormat {
    /// Plain text (`.txt`).
    Txt,
    /// Markdown (`.md`).
    Markdown,
    /// Synchronized lyrics (`.lrc`).
    Lrc,
}

/// Parameters controlling text rendering for preview, clipboard and file export.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExportTextOptions {
    /// Output format.
    pub format: ExportTextFormat,
    /// Include artist/BPM/meter/key header (TXT & Markdown).
    pub include_metadata: bool,
    /// Include empty sections (TXT & Markdown).
    pub include_empty_sections: bool,
    /// Append per-line syllable counts ` (N)` (TXT & Markdown).
    pub include_syllable_counts: bool,
    /// Include bar counts on section headings (Markdown).
    pub include_bar_counts: bool,
    /// Emit empty timestamp lines for rest bars (LRC).
    pub include_rests: bool,
    /// Emit per-word `<mm:ss.xx>` timestamps (Enhanced LRC).
    pub enhanced_lrc: bool,
    /// Optional formatted key string (e.g. `"a-Moll"` / `"A minor"`).
    #[specta(optional)]
    pub key_label: Option<String>,
    /// Localized singular unit for bar count (`"Takt"` / `"bar"`).
    pub bars_unit_one: String,
    /// Localized plural unit for bar count (`"Takte"` / `"bars"`).
    pub bars_unit_other: String,
}

/// Renders `project` to TXT, Markdown or LRC via `lwh-core::export`.
#[tauri::command]
pub fn export_render_text(
    app: AppHandle,
    project: Project,
    options: ExportTextOptions,
) -> Result<String, CommandError> {
    match options.format {
        ExportTextFormat::Txt => Ok(export_txt(
            &project,
            &TxtExportOptions {
                include_metadata: options.include_metadata,
                include_empty_sections: options.include_empty_sections,
                include_syllable_counts: options.include_syllable_counts,
                key_label: options.key_label,
            },
        )),
        ExportTextFormat::Markdown => Ok(export_markdown(
            &project,
            &MarkdownExportOptions {
                include_metadata: options.include_metadata,
                include_bar_counts: options.include_bar_counts,
                include_empty_sections: options.include_empty_sections,
                include_syllable_counts: options.include_syllable_counts,
                key_label: options.key_label,
                bars_unit_one: options.bars_unit_one,
                bars_unit_other: options.bars_unit_other,
            },
        )),
        ExportTextFormat::Lrc => export_lrc(
            &project,
            &LrcExportOptions {
                include_rests: options.include_rests,
                enhanced: options.enhanced_lrc,
                app_version: app.package_info().version.to_string(),
            },
        )
        .map_err(CommandError::from),
    }
}

/// Atomically writes UTF-8 text `content` to `path` (chosen via native Save dialog).
#[tauri::command]
pub async fn export_write_text(path: String, content: String) -> Result<(), CommandError> {
    lwh_core::io::write_atomic(&PathBuf::from(path), content.as_bytes()).map_err(CommandError::from)
}

/// Atomically writes raw `bytes` (e.g. a generated PDF) to `path`.
#[tauri::command]
pub async fn export_write_binary(path: String, bytes: Vec<u8>) -> Result<(), CommandError> {
    lwh_core::io::write_atomic(&PathBuf::from(path), &bytes).map_err(CommandError::from)
}
