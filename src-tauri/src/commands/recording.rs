//! Scratch-take recording, mixing and file commands (plan S13).
//!
//! Recording itself lives in [`crate::audio::Recorder`]; these commands adapt
//! it to IPC, persist the chosen input device, write take WAVs into the
//! project's takes folder and feed decoded takes to the playback mixer.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use lwh_core::audio::{
    audible_flags, decode_file, downmix_mono, is_valid_take_file_name, peak_envelope,
    write_take_wav,
};
use lwh_core::project::{Take, takes_dir_for_project_file};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Emitter, State};

use crate::audio::{
    InputDeviceInfo, RecordingMode, RecordingStartInfo, RecordingStatus, TakeSource,
    list_input_devices,
};
use crate::error::CommandError;
use crate::state::AppState;
use crate::storage::settings::SETTINGS_CHANGED_EVENT;

/// Outcome of `recording_stop`: the written WAV plus its placement facts.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecordingResult {
    /// Bare WAV file name inside the takes folder.
    pub file_name: String,
    /// Compensated timeline position of the first sample in seconds.
    pub start_sec: f64,
    /// Recording length in seconds.
    pub duration_sec: f64,
    /// Sample rate of the written WAV in Hz.
    pub sample_rate: u32,
    /// Channel count of the written WAV (1 = mono).
    pub channels: u16,
    /// Manual offset (settings) that was applied, in milliseconds.
    pub manual_offset_ms: i32,
    /// Total compensation applied (intent − placement) in milliseconds.
    pub compensation_ms: i32,
    /// Input device the take was captured on.
    pub device_name: String,
}

/// One take handed to the mixer: metadata plus its resolved WAV path.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TakeMixInput {
    /// Take metadata from the project.
    pub take: Take,
    /// Absolute path of the take WAV on disk.
    pub path: String,
}

/// Lists available audio input devices.
#[tauri::command]
pub async fn recording_devices() -> Result<Vec<InputDeviceInfo>, CommandError> {
    tauri::async_runtime::spawn_blocking(list_input_devices)
        .await
        .map_err(|err| CommandError::internal(format!("device listing panicked: {err}")))?
        .map_err(CommandError::from)
}

/// Selects the active input device (`None` = system default) and persists it.
#[tauri::command]
pub async fn recording_set_device(
    app: AppHandle,
    state: State<'_, AppState>,
    device_id: Option<String>,
) -> Result<(), CommandError> {
    let clean = device_id.filter(|id| !id.trim().is_empty());
    state
        .recorder
        .restart_stream(clean.as_deref())
        .map_err(CommandError::from)?;
    if let Err(err) = state.settings.set_audio_input_device(clean) {
        log::error!("could not save input device setting: {err}");
        return Err(CommandError::from(err));
    }
    let next = state.settings.get();
    if let Err(err) = app.emit(SETTINGS_CHANGED_EVENT, &next) {
        log::warn!("could not broadcast settings change: {err}");
    }
    Ok(())
}

/// Opens the input stream for level metering (no capture).
#[tauri::command]
pub fn recording_monitor_start(state: State<'_, AppState>) -> Result<(), CommandError> {
    let device_id = state.settings.get().audio_input_device;
    state
        .recorder
        .start_monitoring(device_id.as_deref())
        .map_err(CommandError::from)
}

/// Closes the input stream (level metering stops).
#[tauri::command]
pub fn recording_monitor_stop(state: State<'_, AppState>) -> Result<(), CommandError> {
    state.recorder.stop_monitoring().map_err(CommandError::from)
}

/// Current recorder snapshot (state, levels, elapsed, auto-stop flag).
#[tauri::command]
pub fn recording_status(state: State<'_, AppState>) -> RecordingStatus {
    state.recorder.status()
}

/// Starts a take from the playhead or punched into the loop (plan S13).
#[tauri::command]
pub fn recording_start(
    state: State<'_, AppState>,
    mode: RecordingMode,
    count_in_bars: u32,
) -> Result<RecordingStartInfo, CommandError> {
    let settings = state.settings.get();
    state
        .recorder
        .start_recording(
            &state.engine,
            mode,
            count_in_bars.min(4),
            settings.recording_offset_ms,
            settings.audio_input_device.as_deref(),
        )
        .map_err(CommandError::from)
}

fn unique_take_file_name(dir: &Path) -> String {
    let now = time::OffsetDateTime::now_utc();
    let stamp = format!(
        "{:04}{:02}{:02}-{:02}{:02}{:02}",
        now.year(),
        now.month() as u8,
        now.day(),
        now.hour(),
        now.minute(),
        now.second()
    );
    let mut name = format!("take-{stamp}.wav");
    let mut counter = 2u32;
    while dir.join(&name).exists() {
        name = format!("take-{stamp}-{counter}.wav");
        counter += 1;
    }
    name
}

/// Stops the take, writes its WAV into `takes_dir` and reports the result.
#[tauri::command]
pub async fn recording_stop(
    state: State<'_, AppState>,
    takes_dir: String,
) -> Result<RecordingResult, CommandError> {
    let engine = Arc::clone(&state.engine);
    let recorder = &state.recorder;
    let take = recorder
        .stop_recording(&engine)
        .map_err(CommandError::from)?;
    let sample_rate = take.sample_rate;
    let duration_sec = take.samples.len() as f64 / f64::from(sample_rate.max(1));
    let manual_offset_ms = take.manual_offset_ms;
    let compensation_ms = take.compensation_ms;
    let start_sec = take.start_sec;
    let device_name = take.device_name.clone();
    let dir = PathBuf::from(&takes_dir);
    let (file_name, write_result) = tauri::async_runtime::spawn_blocking(move || {
        let name = unique_take_file_name(&dir);
        let target = dir.join(&name);
        (name, write_take_wav(&target, &take.samples, sample_rate))
    })
    .await
    .map_err(|err| CommandError::internal(format!("take write panicked: {err}")))?;
    write_result.map_err(CommandError::from)?;
    Ok(RecordingResult {
        file_name,
        start_sec,
        duration_sec,
        sample_rate,
        channels: 1,
        manual_offset_ms,
        compensation_ms,
        device_name,
    })
}

/// Discards the running take and pauses playback.
#[tauri::command]
pub fn recording_cancel(state: State<'_, AppState>) -> Result<(), CommandError> {
    state
        .recorder
        .cancel_recording(&state.engine)
        .map_err(CommandError::from)
}

/// Resolves the takes folder: beside the `.lwh` file for saved projects,
/// app-data `takes/<id>/` while unsaved (plan S13).
#[tauri::command]
pub fn takes_dir(
    state: State<'_, AppState>,
    project_id: String,
    project_file_path: Option<String>,
) -> String {
    if let Some(file_path) = project_file_path
        .as_deref()
        .filter(|p| !p.trim().is_empty())
        && let Some(dir) = takes_dir_for_project_file(Path::new(file_path))
    {
        return dir.display().to_string();
    }
    state
        .paths
        .takes_dir_for_project(&project_id)
        .display()
        .to_string()
}

/// Decodes all takes and replaces the engine mixer layers; returns the ids
/// of takes whose files are missing or unreadable.
#[tauri::command]
pub async fn takes_set_mix(
    state: State<'_, AppState>,
    takes: Vec<TakeMixInput>,
) -> Result<Vec<String>, CommandError> {
    let engine = Arc::clone(&state.engine);
    tauri::async_runtime::spawn_blocking(move || {
        let flags: Vec<(bool, bool)> = takes.iter().map(|t| (t.take.muted, t.take.solo)).collect();
        let audible = audible_flags(&flags);
        let mut sources = Vec::new();
        let mut unavailable = Vec::new();
        for (input, is_audible) in takes.iter().zip(audible) {
            match decode_take_source(input, is_audible) {
                Ok(source) => sources.push(source),
                Err(err) => {
                    log::warn!("take {} unavailable: {err}", input.take.id);
                    unavailable.push(input.take.id.clone());
                }
            }
        }
        engine.set_takes(sources).map_err(CommandError::from)?;
        Ok::<Vec<String>, CommandError>(unavailable)
    })
    .await
    .map_err(|err| CommandError::internal(format!("take mix panicked: {err}")))?
}

fn decode_take_source(input: &TakeMixInput, audible: bool) -> lwh_core::Result<TakeSource> {
    let decoded = decode_file(Path::new(&input.path))?;
    let mono = downmix_mono(&decoded.samples, decoded.channels)?;
    Ok(TakeSource {
        samples: Arc::from(mono),
        channels: 1,
        sample_rate: decoded.sample_rate,
        start_sec: input.take.start_sec,
        gain: input.take.volume,
        audible,
    })
}

/// Peak envelope (`0..=1`, 256 buckets) of a take WAV for its timeline lane.
#[tauri::command]
pub async fn take_peaks(path: String) -> Result<Vec<f32>, CommandError> {
    tauri::async_runtime::spawn_blocking(move || {
        let decoded = decode_file(Path::new(&path))?;
        let mono = downmix_mono(&decoded.samples, decoded.channels)?;
        Ok::<Vec<f32>, lwh_core::Error>(peak_envelope(&mono, 256))
    })
    .await
    .map_err(|err| CommandError::internal(format!("take peaks panicked: {err}")))?
    .map_err(CommandError::from)
}

fn take_file_path(dir: &Path, file_name: &str) -> Result<PathBuf, CommandError> {
    if !is_valid_take_file_name(file_name) {
        return Err(CommandError::from(lwh_core::Error::InvalidArgument(
            format!("invalid take file name: {file_name}"),
        )));
    }
    Ok(dir.join(file_name))
}

/// Deletes one take WAV file (idempotent for already-missing files).
#[tauri::command]
pub fn take_delete_file(path: String) -> Result<(), CommandError> {
    let target = PathBuf::from(&path);
    let file_name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_owned();
    let dir = target.parent().unwrap_or_else(|| Path::new(""));
    let validated = take_file_path(dir, &file_name)?;
    match std::fs::remove_file(&validated) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(CommandError::from(lwh_core::Error::io(&validated, err))),
    }
}

/// Moves take WAVs between takes folders (e.g. beside the project after the
/// first save); returns the file names that could not be moved. With
/// `keep_source` the files are copied instead (Save As of an already saved
/// project: the original `.lwh` keeps its takes, S13b).
#[tauri::command]
pub fn takes_move_files(
    from_dir: String,
    to_dir: String,
    file_names: Vec<String>,
    keep_source: bool,
) -> Vec<String> {
    transfer_take_files(
        &PathBuf::from(&from_dir),
        &PathBuf::from(&to_dir),
        &file_names,
        keep_source,
    )
}

fn transfer_take_files(
    from: &Path,
    to: &Path,
    file_names: &[String],
    keep_source: bool,
) -> Vec<String> {
    if let Err(err) = std::fs::create_dir_all(to) {
        log::warn!("could not create takes folder {}: {err}", to.display());
        return file_names.to_vec();
    }
    let mut failed = Vec::new();
    for name in file_names {
        let (Ok(src), Ok(dst)) = (take_file_path(from, name), take_file_path(to, name)) else {
            failed.push(name.clone());
            continue;
        };
        if src == dst {
            continue;
        }
        if !src.is_file() && dst.is_file() {
            continue;
        }
        let result = if keep_source {
            std::fs::copy(&src, &dst).map(|_| ())
        } else {
            // Cross-device fallback: copy + remove.
            std::fs::rename(&src, &dst)
                .or_else(|_| std::fs::copy(&src, &dst).and_then(|_| std::fs::remove_file(&src)))
        };
        if let Err(err) = result {
            log::warn!("could not transfer take {name}: {err}");
            failed.push(name.clone());
        }
    }
    failed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_as_copies_takes_and_first_save_moves_them() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let old_dir = tmp.path().join("Old.takes");
        let new_dir = tmp.path().join("New.takes");
        std::fs::create_dir_all(&old_dir).expect("mkdir");
        std::fs::write(old_dir.join("take-1.wav"), b"RIFF").expect("write");

        // Regression (S13b): Save As used to *move* the WAVs, so the
        // original project lost its takes. Copy mode keeps the source.
        let failed = transfer_take_files(&old_dir, &new_dir, &["take-1.wav".into()], true);
        assert!(failed.is_empty());
        assert!(old_dir.join("take-1.wav").is_file());
        assert!(new_dir.join("take-1.wav").is_file());

        // First save out of app data still moves.
        let moved_dir = tmp.path().join("Moved.takes");
        let failed = transfer_take_files(&old_dir, &moved_dir, &["take-1.wav".into()], false);
        assert!(failed.is_empty());
        assert!(!old_dir.join("take-1.wav").exists());
        assert!(moved_dir.join("take-1.wav").is_file());

        // Unsafe names never escape the folder.
        let failed = transfer_take_files(&old_dir, &new_dir, &["../x.wav".into()], true);
        assert_eq!(failed, vec!["../x.wav".to_owned()]);
    }
}
