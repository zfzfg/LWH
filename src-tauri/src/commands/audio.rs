//! Audio import, waveform peaks, output devices and playback commands (plan S03).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use lwh_core::audio::{AudioMetadata, ImportProgress, PeakPyramidInfo, import_audio_file};
use lwh_core::project::ProjectAudio;
use serde::Serialize;
use specta::Type;
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Emitter, State};

use crate::audio::{AudioDeviceInfo, LoopRange, PlaybackStatus};
use crate::error::CommandError;
use crate::state::AppState;
use crate::storage::settings::SETTINGS_CHANGED_EVENT;

/// Result of importing an audio beat into memory.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AudioImportResult {
    /// Project audio descriptor (hash, path, duration, sample rate, channels).
    pub audio: ProjectAudio,
    /// Decoded format details and embedded tags.
    pub metadata: AudioMetadata,
    /// Multi-resolution waveform peak pyramid summary.
    pub peaks: PeakPyramidInfo,
    /// `true` when duration exceeds 20 minutes.
    pub long_audio_warning: bool,
}

/// Imports an audio file on a blocking worker thread, streaming progress updates
/// over `progress` and loading the playback buffer into the audio engine.
#[tauri::command]
pub async fn audio_import(
    state: State<'_, AppState>,
    path: String,
    progress: Channel<ImportProgress>,
) -> Result<AudioImportResult, CommandError> {
    let file_path = PathBuf::from(&path);
    let file_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::to_owned)
        .unwrap_or_else(|| path.clone());

    let (target_rate, target_channels) = state.engine.output_format();
    let cancel_token = state.audio.begin_import();
    let worker_cancel = Arc::clone(&cancel_token);
    let worker_path = file_path.clone();

    let imported_res = tauri::async_runtime::spawn_blocking(move || {
        import_audio_file(
            &worker_path,
            target_rate,
            target_channels,
            &worker_cancel,
            &mut |p| {
                let _ = progress.send(p);
            },
        )
    })
    .await
    .map_err(|err| CommandError::internal(format!("import task panicked: {err}")))?;

    let imported = match imported_res {
        Ok(data) => Arc::new(data),
        Err(err) => {
            state.audio.abort_import(&cancel_token);
            return Err(CommandError::from(err));
        }
    };

    if cancel_token.load(Ordering::Relaxed)
        || !state
            .audio
            .finish_import(&cancel_token, Arc::clone(&imported))
    {
        return Err(CommandError::from(lwh_core::Error::Cancelled));
    }

    state
        .engine
        .load_imported(Arc::clone(&imported))
        .map_err(CommandError::from)?;

    let audio = ProjectAudio {
        path,
        relative_path: None,
        file_name,
        hash: imported.hash.clone(),
        duration_sec: imported.metadata.duration_sec,
        sample_rate: imported.metadata.sample_rate,
        channels: imported.metadata.channels,
    };

    Ok(AudioImportResult {
        audio,
        metadata: imported.metadata.clone(),
        peaks: imported.peaks.info(),
        long_audio_warning: imported.long_audio_warning,
    })
}

/// Cancels any active audio import.
#[tauri::command]
pub fn audio_import_cancel(state: State<'_, AppState>) {
    state.audio.cancel_import();
}

/// Returns packed little-endian `i16` `[min, max, rms]` peak triples for `level`.
///
/// Uses a binary `tauri::ipc::Response` (routed alongside `tauri-specta` in `lib.rs`).
#[tauri::command]
pub fn audio_peaks(state: State<'_, AppState>, level: u32) -> Result<Response, CommandError> {
    let imported = state.audio.imported().ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument("no audio imported".into()))
    })?;
    let lvl = imported.peaks.level(level as usize).ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument(format!(
            "peak level {level} does not exist"
        )))
    })?;
    Ok(Response::new(lvl.to_le_bytes()))
}

/// Lists available audio output devices.
#[tauri::command]
pub async fn audio_devices(
    state: State<'_, AppState>,
) -> Result<Vec<AudioDeviceInfo>, CommandError> {
    state.engine.list_devices().map_err(CommandError::from)
}

/// Selects the active output device (`None` = system default) and persists it in settings.
#[tauri::command]
pub async fn audio_set_device(
    app: AppHandle,
    state: State<'_, AppState>,
    device_id: Option<String>,
) -> Result<(), CommandError> {
    let clean = device_id.filter(|id| !id.trim().is_empty());
    state
        .engine
        .set_device(clean.clone())
        .map_err(CommandError::from)?;
    if let Err(err) = state.settings.set_audio_output_device(clean) {
        log::error!("could not save audio device setting: {err}");
        return Err(CommandError::from(err));
    }
    let next = state.settings.get();
    if let Err(err) = app.emit(SETTINGS_CHANGED_EVENT, &next) {
        log::warn!("could not broadcast settings change: {err}");
    }
    Ok(())
}

/// Starts or resumes playback.
#[tauri::command]
pub fn playback_play(state: State<'_, AppState>) -> Result<(), CommandError> {
    state.engine.play().map_err(CommandError::from)
}

/// Counts in `bars` bars, then starts playback exactly at the playhead (S08).
#[tauri::command]
pub fn playback_play_count_in(state: State<'_, AppState>, bars: u32) -> Result<(), CommandError> {
    state
        .engine
        .play_count_in(bars.min(4))
        .map_err(CommandError::from)
}

/// Pauses playback (with a 5-ms click-free fade-out).
#[tauri::command]
pub fn playback_pause(state: State<'_, AppState>) -> Result<(), CommandError> {
    state.engine.pause().map_err(CommandError::from)
}

/// Seeks to `position_sec` seconds.
#[tauri::command]
pub fn playback_seek(state: State<'_, AppState>, position_sec: f64) -> Result<(), CommandError> {
    state.engine.seek(position_sec).map_err(CommandError::from)
}

/// Sets the loop boundaries and active flag.
#[tauri::command]
pub fn playback_set_loop(
    state: State<'_, AppState>,
    loop_range: LoopRange,
) -> Result<(), CommandError> {
    state
        .engine
        .set_loop(loop_range)
        .map_err(CommandError::from)
}

/// Sets relative playback volume (`0.0..=1.0`).
#[tauri::command]
pub fn playback_set_volume(state: State<'_, AppState>, volume: f32) -> Result<(), CommandError> {
    state.engine.set_volume(volume).map_err(CommandError::from)
}

/// Subscribes to real-time playback status updates (~30 Hz while playing).
#[tauri::command]
pub fn playback_subscribe(
    window: tauri::Window,
    state: State<'_, AppState>,
    channel: Channel<PlaybackStatus>,
) -> Result<PlaybackStatus, CommandError> {
    state
        .engine
        .subscribe(window.label().to_owned(), channel)
        .map_err(CommandError::from)
}
