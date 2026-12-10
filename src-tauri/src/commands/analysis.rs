//! Grid analysis (tempo/beat/meter) and engine grid/metronome commands (plan S05).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use lwh_core::analysis::beat_this::grid_cache_file_name;
use lwh_core::analysis::structure::{
    StructureAnalysis, analyze_structure, structure_cache_file_name_for,
};
use lwh_core::analysis::{
    AnalysisMethod, AnalysisProgress, AnalysisStage, GridAnalysis, analyze_grid,
};
use lwh_core::audio::ANALYSIS_SAMPLE_RATE;
use lwh_core::project::Grid;
use tauri::State;
use tauri::ipc::Channel;

use crate::audio::{EngineGrid, MetronomeSettings};
use crate::error::CommandError;
use crate::state::AppState;

/// Cache path for an audio hash and analyser: DSP keeps
/// `<cache>/analysis/<hash>-v<algo>.json` (S05), ML results use
/// `<hash>-ml-<variant>-v<n>.json` (S14), so the caches never mix.
fn cache_path(state: &AppState, hash: &str, method: AnalysisMethod) -> PathBuf {
    state
        .paths
        .cache
        .join("analysis")
        .join(grid_cache_file_name(hash, method))
}

/// Runs the grid analysis for the currently imported audio on a blocking
/// worker thread, streaming stage progress over `progress`.
///
/// Results are cached below the cache directory keyed by the audio content
/// hash and the analyser, so reopening the same file reuses them (plan S05
/// acceptance). A corrupt cache entry is ignored and recomputed.
///
/// With the precise analysis enabled and its model installed (S14, feature
/// `ml`) Beat This! runs instead of the DSP pipeline; if the model fails to
/// load or run, the DSP result is returned (its `method` says `dsp`).
#[tauri::command]
pub async fn analysis_grid(
    state: State<'_, AppState>,
    progress: Channel<AnalysisProgress>,
) -> Result<GridAnalysis, CommandError> {
    let imported = state.audio.imported().ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument("no audio imported".into()))
    })?;

    let (method, model) =
        crate::ml::selected_method(&state.paths.models_dir(), &state.settings.get());
    let cache_file = cache_path(&state, &imported.hash, method);
    if let Ok(bytes) = std::fs::read(&cache_file)
        && let Ok(cached) = serde_json::from_slice::<GridAnalysis>(&bytes)
        && cached.method == method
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
        let mut report = |p: AnalysisProgress| {
            let _ = progress.send(p);
        };
        if let Some(model) = model {
            match crate::ml::analyze_ml(
                &samples.analysis_mono_22k,
                ANALYSIS_SAMPLE_RATE,
                &model,
                method,
                &worker_token,
                &mut report,
            ) {
                Err(lwh_core::Error::Cancelled) => return Err(lwh_core::Error::Cancelled),
                Err(err) => {
                    log::warn!("precise analysis failed, using the standard analysis: {err}");
                }
                ok => return ok,
            }
        }
        analyze_grid(
            &samples.analysis_mono_22k,
            ANALYSIS_SAMPLE_RATE,
            &worker_token,
            &mut report,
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

    // A fallback result belongs to the DSP cache, not to the ML one.
    let cache_file = cache_path(&state, &imported.hash, analysis.method);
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

/// Cache path for a structure result under `grid`:
/// `<cache>/analysis/<hash>-structure-<grid-fingerprint>-v<n>.json` (S06, S14).
fn structure_cache_path(state: &AppState, hash: &str, grid: &Grid) -> PathBuf {
    state
        .paths
        .cache
        .join("analysis")
        .join(structure_cache_file_name_for(hash, grid))
}

/// Runs the structure analysis (sections, vocal space, key) for the currently
/// imported audio under the supplied grid on a blocking worker thread,
/// streaming stage progress over `progress` (plan S06). Results are cached
/// below the cache directory keyed by the audio content hash.
#[tauri::command]
pub async fn analysis_structure(
    state: State<'_, AppState>,
    grid: Grid,
    progress: Channel<AnalysisProgress>,
) -> Result<StructureAnalysis, CommandError> {
    let imported = state.audio.imported().ok_or_else(|| {
        CommandError::from(lwh_core::Error::InvalidArgument("no audio imported".into()))
    })?;

    // The cache key includes a fingerprint of the grid (S14): another
    // analyser or a manual grid edit never reuses a foreign partition.
    let cache_file = structure_cache_path(&state, &imported.hash, &grid);
    let duration_sec = imported.analysis_mono_22k.len() as f64 / f64::from(ANALYSIS_SAMPLE_RATE);
    let expected_bars = lwh_core::analysis::structure::total_bars_for(&grid, duration_sec);
    if let Ok(bytes) = std::fs::read(&cache_file)
        && let Ok(cached) = serde_json::from_slice::<StructureAnalysis>(&bytes)
        && cached.total_bars == expected_bars
    {
        let _ = progress.send(AnalysisProgress {
            stage: AnalysisStage::EstimatingKey,
            percent: 100,
        });
        return Ok(cached);
    }

    let token = state.analysis.begin();
    let worker_token = Arc::clone(&token);
    let samples = Arc::clone(&imported);
    let result = tauri::async_runtime::spawn_blocking(move || {
        analyze_structure(
            &samples.analysis_mono_22k,
            ANALYSIS_SAMPLE_RATE,
            &grid,
            &worker_token,
            &mut |p| {
                let _ = progress.send(p);
            },
        )
    })
    .await
    .map_err(|err| CommandError::internal(format!("structure analysis task panicked: {err}")))?;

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
            "could not write structure cache {}: {err}",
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
