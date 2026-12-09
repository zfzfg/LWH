//! Grid analysis (tempo/beat/meter) and engine grid/metronome commands (plan S05).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use lwh_core::analysis::{
    AnalysisProgress, AnalysisStage, GridAnalysis, analysis_cache_file_name, analyze_grid,
};
use lwh_core::audio::ANALYSIS_SAMPLE_RATE;
use lwh_core::project::Grid;
use tauri::State;
use tauri::ipc::Channel;

use crate::audio::{EngineGrid, MetronomeSettings};
use crate::error::CommandError;
use crate::state::AppState;

/// Cache path for an audio hash: `<cache>/analysis/<hash>-v<algo>.json` (S05).
fn cache_path(state: &AppState, hash: &str) -> PathBuf {
    state
        .paths
        .cache
        .join("analysis")
        .join(analysis_cache_file_name(hash))
}

/// Runs the grid analysis for the currently imported audio on a blocking
/// worker thread, streaming stage progress over `progress`.
///
/// Results are cached below the cache directory keyed by the audio content
/// hash, so reopening the same file reuses them (plan S05 acceptance). A
/// corrupt cache entry is ignored and recomputed.
#[tauri::command]
pub async fn analysis_grid(
    state: State<'_, AppState>,
    progress: Channel<AnalysisProgress>,
) -> Result<GridAnalysis, CommandError> {
    let imported = state.audio.imported().ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument("no audio imported".into()))
    })?;

    let cache_file = cache_path(&state, &imported.hash);
    if let Ok(bytes) = std::fs::read(&cache_file)
        && let Ok(cached) = serde_json::from_slice::<GridAnalysis>(&bytes)
    {
        let _ = progress.send(AnalysisProgress {
            stage: AnalysisStage::DetectingMeter,
            percent: 100,
        });
        return Ok(cached);
    }

    let token = state.analysis.begin();
    let worker_token = Arc::clone(&token);
    let samples = Arc::clone(&imported);
    let result = tauri::async_runtime::spawn_blocking(move || {
        analyze_grid(
            &samples.analysis_mono_22k,
            ANALYSIS_SAMPLE_RATE,
            &worker_token,
            &mut |p| {
                let _ = progress.send(p);
            },
        )
    })
    .await
    .map_err(|err| CommandError::internal(format!("analysis task panicked: {err}")))?;

    let analysis = match result {
        Ok(a) => a,
        Err(err) => {
            state.analysis.abort(&token);
            return Err(CommandError::from(err));
        }
    };
    if token.load(Ordering::Relaxed) || !state.analysis.finish(&token) {
        return Err(CommandError::from(lwh_core::Error::Cancelled));
    }

    if let Ok(bytes) = serde_json::to_vec(&analysis)
        && let Err(err) = lwh_core::io::write_atomic(&cache_file, &bytes)
    {
        log::warn!(
            "could not write analysis cache {}: {err}",
            cache_file.display()
        );
    }
    Ok(analysis)
}

/// Cancels any active grid analysis.
#[tauri::command]
pub fn analysis_cancel(state: State<'_, AppState>) {
    state.analysis.cancel();
}

/// Sets (or clears) the musical grid the engine metronome follows.
#[tauri::command]
pub fn engine_set_grid(state: State<'_, AppState>, grid: Option<Grid>) -> Result<(), CommandError> {
    state
        .engine
        .set_grid(grid.as_ref().map(EngineGrid::from))
        .map_err(CommandError::from)
}

/// Enables/disables the metronome and sets its volume.
#[tauri::command]
pub fn engine_set_metronome(
    state: State<'_, AppState>,
    settings: MetronomeSettings,
) -> Result<(), CommandError> {
    state
        .engine
        .set_metronome(settings)
        .map_err(CommandError::from)
}
