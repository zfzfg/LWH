//! Karaoke video export support: stereo 48 kHz PCM chunks of the imported
//! beat for the frontend WebCodecs encoder, plus chunked file writing so the
//! finished MP4 streams to disk instead of one giant IPC payload.
//!
//! The frontend renders the karaoke frames and encodes H.264 + AAC (320 kbit/s)
//! in the webview; Rust only supplies the decoded audio (already in memory for
//! playback) resampled once to the export format.

use std::path::PathBuf;

use lwh_core::audio::prepare_playback_buffer;
use serde::Serialize;
use specta::Type;
use tauri::State;
use tauri::ipc::Response;

use crate::error::CommandError;
use crate::state::{AppState, ExportPcm};

/// Sample rate of the audio handed to the video encoder.
pub const VIDEO_AUDIO_SAMPLE_RATE: u32 = 48_000;
/// Channel count of the audio handed to the video encoder (stereo).
pub const VIDEO_AUDIO_CHANNELS: u16 = 2;
/// Upper bound for one `audio_export_chunk` call (10 seconds of frames).
const MAX_CHUNK_FRAMES: u32 = 480_000;

/// Format of the prepared export audio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct VideoAudioInfo {
    /// Sample rate in Hz (48 000).
    pub sample_rate: u32,
    /// Channel count (2).
    pub channels: u16,
    /// Total frame count (at most ~24 h of audio fits the `u32`).
    pub frames: u32,
}

/// Prepares (once, then cached per beat hash) the stereo 48 kHz PCM of the
/// imported audio and returns its format.
#[tauri::command]
pub async fn audio_export_prepare(
    state: State<'_, AppState>,
) -> Result<VideoAudioInfo, CommandError> {
    if let Some(pcm) = state.audio.export_pcm() {
        return Ok(VideoAudioInfo {
            sample_rate: VIDEO_AUDIO_SAMPLE_RATE,
            channels: VIDEO_AUDIO_CHANNELS,
            frames: u32::try_from(pcm.frames).unwrap_or(u32::MAX),
        });
    }
    let imported = state.audio.imported().ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument("no audio imported".into()))
    })?;
    let hash = imported.hash.clone();
    let prepared = tauri::async_runtime::spawn_blocking(move || {
        prepare_playback_buffer(
            &imported.source_samples,
            imported.source_channels,
            imported.source_sample_rate,
            VIDEO_AUDIO_CHANNELS,
            VIDEO_AUDIO_SAMPLE_RATE,
        )
        .map(|samples| ExportPcm {
            frames: (samples.len() / usize::from(VIDEO_AUDIO_CHANNELS)) as u64,
            samples,
            source_hash: hash,
        })
    })
    .await
    .map_err(|err| CommandError::internal(format!("audio export task panicked: {err}")))?
    .map_err(CommandError::from)?;
    let frames = u32::try_from(prepared.frames).unwrap_or(u32::MAX);
    state.audio.set_export_pcm(prepared);
    Ok(VideoAudioInfo {
        sample_rate: VIDEO_AUDIO_SAMPLE_RATE,
        channels: VIDEO_AUDIO_CHANNELS,
        frames,
    })
}

/// Little-endian interleaved `f32` bytes of `pcm` frames
/// `[start_frame, start_frame + frame_count)` clamped to what exists.
fn chunk_bytes(pcm: &ExportPcm, start_frame: u64, frame_count: u32) -> Vec<u8> {
    let channels = usize::from(VIDEO_AUDIO_CHANNELS);
    let start = (start_frame as usize).saturating_mul(channels);
    if start >= pcm.samples.len() {
        return Vec::new();
    }
    let end = start
        .saturating_add((frame_count as usize).saturating_mul(channels))
        .min(pcm.samples.len());
    let mut bytes = Vec::with_capacity((end - start) * size_of::<f32>());
    for sample in &pcm.samples[start..end] {
        bytes.extend_from_slice(&sample.to_le_bytes());
    }
    bytes
}

/// Returns interleaved `f32` PCM frames as a binary response (like `audio_peaks`).
#[tauri::command]
pub fn audio_export_chunk(
    state: State<'_, AppState>,
    start_frame: u64,
    frame_count: u32,
) -> Result<Response, CommandError> {
    let pcm = state.audio.export_pcm().ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument(
            "audio export not prepared".into(),
        ))
    })?;
    let count = frame_count.min(MAX_CHUNK_FRAMES);
    Ok(Response::new(chunk_bytes(&pcm, start_frame, count)))
}

/// Starts a chunked file export to `path`; returns the export token.
#[tauri::command]
pub fn export_file_begin(state: State<'_, AppState>, path: String) -> Result<String, CommandError> {
    state
        .video_exports
        .begin(&PathBuf::from(path))
        .map_err(CommandError::from)
}

/// Appends one chunk (the frontend sends ≤ 256 KiB slices) to a chunked export.
#[tauri::command]
pub fn export_file_append(
    state: State<'_, AppState>,
    token: String,
    bytes: Vec<u8>,
) -> Result<(), CommandError> {
    state
        .video_exports
        .append(&token, &bytes)
        .map_err(CommandError::from)
}

/// Finishes a chunked export, renaming the temp file onto the destination.
#[tauri::command]
pub fn export_file_finish(state: State<'_, AppState>, token: String) -> Result<(), CommandError> {
    state
        .video_exports
        .finish(&token)
        .map_err(CommandError::from)
}

/// Aborts a chunked export and removes its temp file.
#[tauri::command]
pub fn export_file_abort(state: State<'_, AppState>, token: String) {
    state.video_exports.abort(&token);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::VideoExportFiles;

    fn test_pcm(frames: u64) -> ExportPcm {
        ExportPcm {
            samples: (0..frames * 2).map(|i| i as f32).collect(),
            frames,
            source_hash: "test".into(),
        }
    }

    #[test]
    fn chunk_bytes_slices_interleaved_frames() {
        let pcm = test_pcm(4);
        let bytes = chunk_bytes(&pcm, 1, 2);
        let values: Vec<f32> = bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| f32::from_le_bytes(*c))
            .collect();
        assert_eq!(values, vec![2.0, 3.0, 4.0, 5.0]);
        // Past the end clamps; far past the end is empty.
        assert_eq!(chunk_bytes(&pcm, 3, 100).len(), 2 * 4);
        assert!(chunk_bytes(&pcm, 100, 10).is_empty());
    }

    #[test]
    fn chunked_file_export_writes_on_finish_and_removes_on_abort() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("karaoke.mp4");
        let files = VideoExportFiles::default();

        let token = files.begin(&dest).unwrap();
        files.append(&token, b"hello ").unwrap();
        files.append(&token, b"video").unwrap();
        assert!(!dest.exists(), "destination appears only on finish");
        files.finish(&token).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"hello video");

        let token = files.begin(&dest).unwrap();
        files.append(&token, b"junk").unwrap();
        files.abort(&token);
        assert_eq!(std::fs::read(&dest).unwrap(), b"hello video");
        // No temp leftovers either way.
        let leftovers: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".part-"))
            .collect();
        assert!(leftovers.is_empty());

        assert!(files.append("unknown", b"x").is_err());
        assert!(files.finish("unknown").is_err());
        files.abort("unknown"); // idempotent
    }
}
