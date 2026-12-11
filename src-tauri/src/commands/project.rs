//! Project persistence, `.lwhz` packages, recents and recovery commands (plan S09).

use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use lwh_core::analysis::structure::structure_cache_file_name_for;
use lwh_core::audio::hash_file;
use lwh_core::project::{
    Project, ProjectAudio, audio_search_candidates, compute_relative_path,
    deserialize_project_json, serialize_project_json,
};
use serde::Serialize;
use specta::Type;
use tauri::{AppHandle, Emitter, State};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::error::CommandError;
use crate::state::AppState;
use crate::storage::recent::{RECENTS_CHANGED_EVENT, RecentProjectEntry};
use crate::storage::recovery::{
    RecoveryEntry, discard_snapshot, list_snapshots, load_snapshot, save_snapshot,
};

/// Result of verifying a project's backing audio on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ProjectAudioStatus {
    /// Found on disk and its BLAKE3 hash matches `project.audio.hash`.
    Ok,
    /// Found on disk, but its BLAKE3 hash differs from the saved project.
    HashMismatch,
    /// No candidate file exists on disk.
    Missing,
}

/// Outcome of opening a `.lwh` file, `.lwhz` package or recovery snapshot.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ProjectOpenResult {
    /// Parsed and validated project.
    pub project: Project,
    /// Path to the `.lwh` project file on disk (`None` for unsaved recovery).
    pub file_path: Option<String>,
    /// Verification result for the backing audio file.
    pub audio_status: ProjectAudioStatus,
    /// Best candidate path found on disk (`None` when `audio_status == Missing`).
    pub resolved_audio_path: Option<String>,
    /// BLAKE3 hash of the found file (`None` when `Missing`).
    pub actual_audio_hash: Option<String>,
}

/// Result of checking a manually picked replacement audio file's hash.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AudioHashCheck {
    /// Whether the file's BLAKE3 hash equals the project's expected hash.
    pub matches: bool,
    /// Actual `blake3:...` hash of the checked file.
    pub actual_hash: String,
}

fn resolve_audio_on_disk(
    project_dir: Option<&Path>,
    audio: &ProjectAudio,
) -> (ProjectAudioStatus, Option<String>, Option<String>) {
    let candidates = audio_search_candidates(project_dir, audio);
    let mut mismatch: Option<(String, String)> = None;

    for candidate in candidates {
        if !candidate.is_file() {
            continue;
        }
        match hash_file(&candidate) {
            Ok(actual) if actual == audio.hash => {
                return (
                    ProjectAudioStatus::Ok,
                    Some(candidate.display().to_string()),
                    Some(actual),
                );
            }
            Ok(actual) if mismatch.is_none() => {
                mismatch = Some((candidate.display().to_string(), actual));
            }
            _ => {}
        }
    }

    if let Some((path, actual)) = mismatch {
        (ProjectAudioStatus::HashMismatch, Some(path), Some(actual))
    } else {
        (ProjectAudioStatus::Missing, None, None)
    }
}

fn emit_recents_changed(app: &AppHandle, entries: &[RecentProjectEntry]) {
    if let Err(err) = app.emit(RECENTS_CHANGED_EVENT, entries) {
        log::warn!("could not broadcast recents change: {err}");
    }
}

fn finalize_open_result(
    mut project: Project,
    project_file_path: Option<String>,
) -> ProjectOpenResult {
    let project_dir = project_file_path
        .as_deref()
        .and_then(|p| Path::new(p).parent());
    let (audio_status, resolved_audio_path, actual_audio_hash) =
        resolve_audio_on_disk(project_dir, &project.audio);
    if let Some(found) = &resolved_audio_path {
        project.audio.path = found.clone();
        if let Some(dir) = project_dir {
            project.audio.relative_path = compute_relative_path(dir, Path::new(found));
        }
    }
    ProjectOpenResult {
        project,
        file_path: project_file_path,
        audio_status,
        resolved_audio_path,
        actual_audio_hash,
    }
}

/// Saves `project` atomically as a `.lwh` JSON file at `path`, updates recents,
/// clears the recovery snapshot and clears the dirty flag.
#[tauri::command]
pub async fn project_save(
    app: AppHandle,
    state: State<'_, AppState>,
    mut project: Project,
    path: String,
) -> Result<Project, CommandError> {
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        project.audio.relative_path = compute_relative_path(parent, Path::new(&project.audio.path));
    }
    let bytes = serialize_project_json(&project).map_err(CommandError::from)?;
    lwh_core::io::write_atomic(&target, &bytes).map_err(CommandError::from)?;

    match state.recents.record(
        path,
        project.meta.title.clone(),
        project.meta.modified_at.clone(),
    ) {
        Ok(entries) => emit_recents_changed(&app, &entries),
        Err(err) => log::warn!("could not update recent projects: {err}"),
    }
    if let Err(err) = discard_snapshot(&state.paths.recovery, &project.id) {
        log::warn!("could not remove recovery snapshot after save: {err}");
    }
    state.dirty.store(false, Ordering::Relaxed);
    Ok(project)
}

/// Opens and validates a `.lwh` file at `path`, resolving its backing audio.
#[tauri::command]
pub async fn project_open(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<ProjectOpenResult, CommandError> {
    let source = PathBuf::from(&path);
    let bytes =
        fs::read(&source).map_err(|e| CommandError::from(lwh_core::Error::io(&source, e)))?;
    let project = deserialize_project_json(&bytes).map_err(CommandError::from)?;

    match state.recents.record(
        path.clone(),
        project.meta.title.clone(),
        project.meta.modified_at.clone(),
    ) {
        Ok(entries) => emit_recents_changed(&app, &entries),
        Err(err) => log::warn!("could not update recent projects: {err}"),
    }

    Ok(finalize_open_result(project, Some(path)))
}

/// Computes the BLAKE3 hash of a candidate replacement audio file.
#[tauri::command]
pub async fn project_check_audio_hash(
    path: String,
    expected_hash: String,
) -> Result<AudioHashCheck, CommandError> {
    let p = PathBuf::from(&path);
    let actual_hash = tauri::async_runtime::spawn_blocking(move || hash_file(&p))
        .await
        .map_err(|err| CommandError::internal(format!("hash task panicked: {err}")))?
        .map_err(CommandError::from)?;
    Ok(AudioHashCheck {
        matches: actual_hash == expected_hash,
        actual_hash,
    })
}

/// Synchronizes the dirty state for close/quit confirmation guards.
#[tauri::command]
pub fn project_set_dirty(state: State<'_, AppState>, dirty: bool) {
    state.dirty.store(dirty, Ordering::Relaxed);
}

/// Exports `project`, its backing audio, take WAVs (S13, from `takes_dir`
/// when given) and any cached analysis files into a `.lwhz` ZIP archive
/// (written atomically via a temporary sibling file).
#[tauri::command]
pub async fn project_export_package(
    state: State<'_, AppState>,
    project: Project,
    dest_path: String,
    takes_dir: Option<String>,
) -> Result<(), CommandError> {
    let dest = PathBuf::from(&dest_path);
    let cache_dir = state.paths.cache.join("analysis");
    let takes_dir = takes_dir.map(PathBuf::from);
    tauri::async_runtime::spawn_blocking(move || {
        write_package(&project, &dest, &cache_dir, takes_dir.as_deref())
    })
    .await
    .map_err(|err| CommandError::internal(format!("package task panicked: {err}")))?
    .map_err(CommandError::from)
}

fn temp_sibling(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".tmp");
    path.with_file_name(name)
}

fn write_package(
    project: &Project,
    dest: &Path,
    cache_dir: &Path,
    takes_dir: Option<&Path>,
) -> lwh_core::Result<()> {
    let audio_path = Path::new(&project.audio.path);
    let mut audio_file =
        fs::File::open(audio_path).map_err(|e| lwh_core::Error::io(audio_path, e))?;

    let mut packaged = project.clone();
    packaged.audio.relative_path = Some(format!("audio/{}", packaged.audio.file_name));
    let project_bytes = serialize_project_json(&packaged)?;

    if let Some(parent) = dest.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| lwh_core::Error::io(parent, e))?;
    }
    let temp = temp_sibling(dest);

    let write_res = (|| -> lwh_core::Result<()> {
        let out = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&temp)
            .map_err(|e| lwh_core::Error::io(&temp, e))?;
        let mut zip = ZipWriter::new(out);
        let deflated = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

        zip.start_file("project.json", deflated)
            .map_err(|e| lwh_core::Error::InvalidProject(format!("zip write failed: {e}")))?;
        zip.write_all(&project_bytes)
            .map_err(|e| lwh_core::Error::io(&temp, e))?;

        let audio_entry = format!("audio/{}", packaged.audio.file_name);
        zip.start_file(audio_entry, stored)
            .map_err(|e| lwh_core::Error::InvalidProject(format!("zip write failed: {e}")))?;
        std::io::copy(&mut audio_file, &mut zip).map_err(|e| lwh_core::Error::io(&temp, e))?;

        // Scratch takes (S13): include every take WAV found in the takes
        // folder; missing files are skipped (the lane shows them missing).
        if let Some(dir) = takes_dir {
            for take in &packaged.takes {
                let src = dir.join(&take.file_name);
                if let Ok(bytes) = fs::read(&src) {
                    let entry_name = format!("takes/{}", take.file_name);
                    zip.start_file(entry_name, deflated).map_err(|e| {
                        lwh_core::Error::InvalidProject(format!("zip write failed: {e}"))
                    })?;
                    zip.write_all(&bytes)
                        .map_err(|e| lwh_core::Error::io(&temp, e))?;
                }
            }
        }

        // Grid caches of every analyser (DSP, small0, final0 – S14) and the
        // structure cache of the project's grid.
        let mut cache_names: Vec<String> = [
            lwh_core::analysis::AnalysisMethod::Dsp,
            lwh_core::analysis::AnalysisMethod::Small0,
            lwh_core::analysis::AnalysisMethod::Final0,
        ]
        .iter()
        .map(|&m| lwh_core::analysis::beat_this::grid_cache_file_name(&packaged.audio.hash, m))
        .collect();
        if let Some(grid) = &packaged.grid {
            cache_names.push(structure_cache_file_name_for(&packaged.audio.hash, grid));
        }
        for cache_name in cache_names {
            let src = cache_dir.join(&cache_name);
            if let Ok(bytes) = fs::read(&src) {
                let entry_name = format!("cache/{cache_name}");
                zip.start_file(entry_name, deflated).map_err(|e| {
                    lwh_core::Error::InvalidProject(format!("zip write failed: {e}"))
                })?;
                zip.write_all(&bytes)
                    .map_err(|e| lwh_core::Error::io(&temp, e))?;
            }
        }

        let file = zip
            .finish()
            .map_err(|e| lwh_core::Error::InvalidProject(format!("zip finalize failed: {e}")))?;
        file.sync_all().map_err(|e| lwh_core::Error::io(&temp, e))?;
        fs::rename(&temp, dest).map_err(|e| lwh_core::Error::io(dest, e))?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&temp);
    }
    write_res
}

/// Unpacks a `.lwhz` project package into `extract_dir` and opens the resulting
/// `.lwh` project.
#[tauri::command]
pub async fn project_open_package(
    app: AppHandle,
    state: State<'_, AppState>,
    package_path: String,
    extract_dir: String,
) -> Result<ProjectOpenResult, CommandError> {
    let pkg = PathBuf::from(&package_path);
    let target_dir = PathBuf::from(&extract_dir);
    let cache_dir = state.paths.cache.join("analysis");

    let (project, lwh_path) = tauri::async_runtime::spawn_blocking(move || {
        extract_package(&pkg, &target_dir, &cache_dir)
    })
    .await
    .map_err(|err| CommandError::internal(format!("unpack task panicked: {err}")))?
    .map_err(CommandError::from)?;

    let lwh_str = lwh_path.display().to_string();
    match state.recents.record(
        lwh_str.clone(),
        project.meta.title.clone(),
        project.meta.modified_at.clone(),
    ) {
        Ok(entries) => emit_recents_changed(&app, &entries),
        Err(err) => log::warn!("could not update recent projects: {err}"),
    }

    Ok(finalize_open_result(project, Some(lwh_str)))
}

fn sanitize_file_stem(raw: &str) -> String {
    let clean: String = raw
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = clean.trim().trim_matches('.');
    if trimmed.is_empty() {
        "project".into()
    } else {
        trimmed.to_owned()
    }
}

fn extract_package(
    package_path: &Path,
    extract_dir: &Path,
    cache_dir: &Path,
) -> lwh_core::Result<(Project, PathBuf)> {
    let file = fs::File::open(package_path).map_err(|e| lwh_core::Error::io(package_path, e))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| lwh_core::Error::InvalidProject(format!("invalid .lwhz archive: {e}")))?;

    let mut project_bytes = Vec::new();
    {
        let mut entry = archive.by_name("project.json").map_err(|_| {
            lwh_core::Error::InvalidProject("archive does not contain project.json".into())
        })?;
        entry
            .read_to_end(&mut project_bytes)
            .map_err(|e| lwh_core::Error::io(package_path, e))?;
    }
    let mut project = deserialize_project_json(&project_bytes)?;

    fs::create_dir_all(extract_dir).map_err(|e| lwh_core::Error::io(extract_dir, e))?;

    // Extract audio and optional cache entries safely (Zip-Slip check via enclosed_name).
    let audio_name = Path::new(&project.audio.file_name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| lwh_core::Error::InvalidProject("invalid audio fileName".into()))?;
    let expected_audio_entry = format!("audio/{audio_name}");
    let mut extracted_audio_path: Option<PathBuf> = None;
    // Takes land in `<extract>/<stem>.takes/` next to the unpacked `.lwh` (S13).
    let stem = package_path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(sanitize_file_stem)
        .unwrap_or_else(|| sanitize_file_stem(&project.meta.title));
    let takes_extract_dir = extract_dir.join(format!("{stem}.takes"));
    let take_names: std::collections::HashSet<&str> = project
        .takes
        .iter()
        .map(|take| take.file_name.as_str())
        .collect();

    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| lwh_core::Error::InvalidProject(format!("zip read error: {e}")))?;
        if entry.is_dir() {
            continue;
        }
        let Some(safe_rel) = entry.enclosed_name() else {
            return Err(lwh_core::Error::InvalidProject(
                "archive contains unsafe path".into(),
            ));
        };
        let rel_slash = safe_rel.to_string_lossy().replace('\\', "/");

        if rel_slash == expected_audio_entry
            || (extracted_audio_path.is_none() && rel_slash.starts_with("audio/"))
        {
            let target_audio = extract_dir.join(&audio_name);
            let temp = temp_sibling(&target_audio);
            let mut out = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .open(&temp)
                .map_err(|e| lwh_core::Error::io(&temp, e))?;
            if let Err(err) = std::io::copy(&mut entry, &mut out).and_then(|_| out.sync_all()) {
                let _ = fs::remove_file(&temp);
                return Err(lwh_core::Error::io(&temp, err));
            }
            drop(out);
            fs::rename(&temp, &target_audio).map_err(|e| lwh_core::Error::io(&target_audio, e))?;
            extracted_audio_path = Some(target_audio);
        } else if let Some(take_file) = rel_slash
            .strip_prefix("takes/")
            .filter(|name| !name.contains('/') && take_names.contains(name))
        {
            let target_take = takes_extract_dir.join(take_file);
            let temp = temp_sibling(&target_take);
            if let Some(parent) = temp.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let mut out = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .open(&temp)
                .map_err(|e| lwh_core::Error::io(&temp, e))?;
            if let Err(err) = std::io::copy(&mut entry, &mut out).and_then(|_| out.sync_all()) {
                let _ = fs::remove_file(&temp);
                return Err(lwh_core::Error::io(&temp, err));
            }
            drop(out);
            fs::rename(&temp, &target_take).map_err(|e| lwh_core::Error::io(&target_take, e))?;
        } else if let Some(cache_file) = rel_slash.strip_prefix("cache/")
            && !cache_file.contains('/')
            && !cache_file.is_empty()
        {
            let dest_cache = cache_dir.join(cache_file);
            if !dest_cache.exists() {
                let mut buf = Vec::new();
                if entry.read_to_end(&mut buf).is_ok() {
                    let _ = lwh_core::io::write_atomic(&dest_cache, &buf);
                }
            }
        }
    }

    let audio_dest = extracted_audio_path.ok_or_else(|| {
        lwh_core::Error::InvalidProject("archive does not contain backing audio".into())
    })?;
    project.audio.path = audio_dest.display().to_string();
    project.audio.relative_path = Some(audio_name);

    let lwh_path = extract_dir.join(format!("{stem}.lwh"));
    let lwh_bytes = serialize_project_json(&project)?;
    lwh_core::io::write_atomic(&lwh_path, &lwh_bytes)?;

    Ok((project, lwh_path))
}

/// Returns the recent projects list (max 10) with fresh disk existence flags.
#[tauri::command]
pub fn recent_list(state: State<'_, AppState>) -> Vec<RecentProjectEntry> {
    state.recents.list()
}

/// Clears the recent projects list and notifies listeners.
#[tauri::command]
pub fn recent_clear(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<RecentProjectEntry>, CommandError> {
    let entries = state.recents.clear().map_err(CommandError::from)?;
    emit_recents_changed(&app, &entries);
    Ok(entries)
}

/// Removes one entry (by `path`) from the recent projects list and notifies
/// listeners.
#[tauri::command]
pub fn recent_remove(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<RecentProjectEntry>, CommandError> {
    let entries = state.recents.remove(&path).map_err(CommandError::from)?;
    emit_recents_changed(&app, &entries);
    Ok(entries)
}

/// Writes an autosave recovery snapshot to `AppPaths::recovery`.
#[tauri::command]
pub async fn recovery_save(
    state: State<'_, AppState>,
    project: Project,
    file_path: Option<String>,
) -> Result<(), CommandError> {
    save_snapshot(&state.paths.recovery, &project, file_path).map_err(CommandError::from)
}

/// Lists available recovery snapshots, newest first.
#[tauri::command]
pub fn recovery_list(state: State<'_, AppState>) -> Vec<RecoveryEntry> {
    list_snapshots(&state.paths.recovery)
}

/// Loads a recovery snapshot and verifies its backing audio file.
#[tauri::command]
pub async fn recovery_load(
    state: State<'_, AppState>,
    id: String,
) -> Result<ProjectOpenResult, CommandError> {
    let snap = load_snapshot(&state.paths.recovery, &id).map_err(CommandError::from)?;
    Ok(finalize_open_result(snap.project, snap.file_path))
}

/// Discards the recovery snapshot for project `id`.
#[tauri::command]
pub fn recovery_discard(state: State<'_, AppState>, id: String) -> Result<(), CommandError> {
    discard_snapshot(&state.paths.recovery, &id).map_err(CommandError::from)
}

#[cfg(test)]
mod tests {
    use super::*;
    use lwh_core::project::{
        Grid, GridSource, PROJECT_SCHEMA_VERSION, ProjectMeta, Section, SectionKind, SongLanguage,
        Take,
    };

    #[test]
    fn pack_and_unpack_lwhz_preserves_project_audio_and_cache() {
        let dir = tempfile::tempdir().unwrap();
        let audio_src = dir.path().join("beat.wav");
        let audio_bytes = b"RIFF0000WAVEfmt mock-audio-data";
        fs::write(&audio_src, audio_bytes).unwrap();
        let hash = hash_file(&audio_src).unwrap();

        let src_cache = dir.path().join("src-cache");
        fs::create_dir_all(&src_cache).unwrap();
        let grid_cache = lwh_core::analysis::analysis_cache_file_name(&hash);
        fs::write(src_cache.join(&grid_cache), br#"{"bpm":92}"#).unwrap();
        // S14: ML grid caches travel along, each under its own name.
        let ml_cache = lwh_core::analysis::beat_this::grid_cache_file_name(
            &hash,
            lwh_core::analysis::AnalysisMethod::Final0,
        );
        fs::write(src_cache.join(&ml_cache), br#"{"bpm":92.0}"#).unwrap();
        let takes_dir = dir.path().join("Pack Test.takes");
        fs::create_dir_all(&takes_dir).unwrap();
        fs::write(takes_dir.join("take-01.wav"), b"mock-take-bytes").unwrap();

        let project = Project {
            schema_version: PROJECT_SCHEMA_VERSION,
            id: "pkg-1".into(),
            meta: ProjectMeta {
                title: "Pack Test".into(),
                artist: Some("LWH".into()),
                song_language: SongLanguage::De,
                mood: None,
                theme: None,
                keywords: vec![],
                created_at: "2026-12-10T00:00:00Z".into(),
                modified_at: "2026-12-10T00:00:00Z".into(),
            },
            audio: ProjectAudio {
                path: audio_src.display().to_string(),
                relative_path: None,
                file_name: "beat.wav".into(),
                hash: hash.clone(),
                duration_sec: 10.0,
                sample_rate: 44_100,
                channels: 2,
            },
            grid: Some(Grid {
                bpm: 92.0,
                beats_per_bar: 4,
                beat_unit: 4,
                first_downbeat_sec: 0.0,
                source: GridSource::Manual,
                locked: false,
                tempo_segments: vec![],
            }),
            sections: vec![Section {
                id: "s1".into(),
                kind: SectionKind::Verse,
                name: "Strophe 1".into(),
                start_bar: 0,
                bar_count: 4,
                bars_per_line: 1.0,
                lyrics: "Testzeile".into(),
                timing: vec![],
            }],
            notes: "Notiz".into(),
            orphaned_lyrics: vec![],
            takes: vec![Take {
                id: "take-1".into(),
                name: "Take 1".into(),
                file_name: "take-01.wav".into(),
                start_sec: 1.0,
                duration_sec: 2.0,
                sample_rate: 48_000,
                channels: 1,
                created_at: "2026-12-10T00:00:00Z".into(),
                muted: false,
                solo: false,
                volume: 1.0,
                offset_ms: 0,
            }],
            ui: None,
        };

        let lwhz_path = dir.path().join("Pack Test.lwhz");
        write_package(&project, &lwhz_path, &src_cache, Some(&takes_dir)).unwrap();
        assert!(lwhz_path.is_file());

        let extract_dir = dir.path().join("unpacked");
        let dst_cache = dir.path().join("dst-cache");
        let (unpacked, lwh_path) = extract_package(&lwhz_path, &extract_dir, &dst_cache).unwrap();
        assert!(lwh_path.is_file());
        assert_eq!(fs::read(extract_dir.join("beat.wav")).unwrap(), audio_bytes);
        assert_eq!(
            fs::read(extract_dir.join("Pack Test.takes/take-01.wav")).unwrap(),
            b"mock-take-bytes"
        );
        assert_eq!(unpacked.audio.relative_path.as_deref(), Some("beat.wav"));
        assert!(dst_cache.join(&grid_cache).is_file());
        assert!(dst_cache.join(&ml_cache).is_file());

        let loaded = deserialize_project_json(&fs::read(&lwh_path).unwrap()).unwrap();
        assert_eq!(loaded.meta.title, "Pack Test");
        let (status, resolved, _) = resolve_audio_on_disk(Some(&extract_dir), &loaded.audio);
        assert_eq!(status, ProjectAudioStatus::Ok);
        assert_eq!(
            resolved,
            Some(extract_dir.join("beat.wav").display().to_string())
        );
    }

    #[test]
    fn resolve_audio_detects_missing_and_hash_mismatch() {
        let dir = tempfile::tempdir().unwrap();
        let proj_dir = dir.path().join("proj");
        fs::create_dir_all(&proj_dir).unwrap();
        let beat = proj_dir.join("beat.mp3");
        fs::write(&beat, b"original-bytes").unwrap();
        let expected_hash = hash_file(&beat).unwrap();

        let audio = ProjectAudio {
            path: "/nonexistent/beat.mp3".into(),
            relative_path: None,
            file_name: "beat.mp3".into(),
            hash: expected_hash,
            duration_sec: 12.0,
            sample_rate: 44_100,
            channels: 2,
        };

        // Finds file in same folder by fileName and verifies hash.
        let (status, found, _) = resolve_audio_on_disk(Some(&proj_dir), &audio);
        assert_eq!(status, ProjectAudioStatus::Ok);
        assert_eq!(found, Some(beat.display().to_string()));

        // Modified file triggers HashMismatch.
        fs::write(&beat, b"modified-bytes").unwrap();
        let (status, _, _) = resolve_audio_on_disk(Some(&proj_dir), &audio);
        assert_eq!(status, ProjectAudioStatus::HashMismatch);

        // Deleted file triggers Missing.
        fs::remove_file(&beat).unwrap();
        let (status, found, _) = resolve_audio_on_disk(Some(&proj_dir), &audio);
        assert_eq!(status, ProjectAudioStatus::Missing);
        assert!(found.is_none());
    }
}
