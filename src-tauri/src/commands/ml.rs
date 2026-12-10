//! Precise (ML) analysis model management (plan S14, D55).

use lwh_core::analysis::MlModelVariant;
use tauri::State;
use tauri::ipc::Channel;

use crate::error::CommandError;
use crate::ml::{self, DownloadSpec, MlDownloadProgress, MlStatus};
use crate::state::AppState;

/// Feature state: build support and install state of both model variants.
#[tauri::command]
pub fn ml_status(state: State<'_, AppState>) -> MlStatus {
    ml::status(&state.paths.models_dir(), &state.ml)
}

/// Downloads and verifies a model variant (only on explicit user request),
/// streaming progress; resolves with the new status.
#[tauri::command]
pub async fn ml_model_install(
    state: State<'_, AppState>,
    variant: MlModelVariant,
    progress: Channel<MlDownloadProgress>,
) -> Result<MlStatus, CommandError> {
    if !ml::ML_SUPPORTED {
        return Err(CommandError {
            code: ml::ML_UNAVAILABLE.to_owned(),
            message: "this build has no ml support".into(),
            details: None,
        });
    }
    let models_dir = state.paths.models_dir();
    if !ml::is_installed(&models_dir, variant) {
        let Some(token) = state.ml.begin(variant) else {
            return Err(CommandError::from(lwh_core::Error::InvalidArgument(
                "download already running".into(),
            )));
        };
        let spec = DownloadSpec::for_variant(variant);
        let dest = ml::model_path(&models_dir, variant);
        let client = ml::download_client();
        let result =
            ml::download_verified(&client, &spec, &dest, &token, &mut |received, total| {
                let _ = progress.send(MlDownloadProgress {
                    variant,
                    received_bytes: u32::try_from(received).unwrap_or(u32::MAX),
                    total_bytes: u32::try_from(total).unwrap_or(u32::MAX),
                });
            })
            .await;
        state.ml.finish(variant);
        if let Err(err) = &result {
            log::warn!("model download {} failed: {err}", variant.as_str());
        } else {
            log::info!("model {} installed", variant.as_str());
        }
        result?;
    }
    Ok(ml::status(&models_dir, &state.ml))
}

/// Cancels a running download of `variant`.
#[tauri::command]
pub fn ml_model_install_cancel(state: State<'_, AppState>, variant: MlModelVariant) {
    state.ml.cancel(variant);
}

/// Deletes an installed model; resolves with the new status.
#[tauri::command]
pub fn ml_model_remove(
    state: State<'_, AppState>,
    variant: MlModelVariant,
) -> Result<MlStatus, CommandError> {
    let models_dir = state.paths.models_dir();
    state.ml.cancel(variant);
    ml::remove(&models_dir, variant)?;
    Ok(ml::status(&models_dir, &state.ml))
}
