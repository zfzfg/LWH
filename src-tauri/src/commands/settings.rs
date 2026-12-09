//! Settings commands (plan D19).

use tauri::{AppHandle, Emitter, State};

use crate::error::CommandError;
use crate::state::AppState;
use crate::storage::settings::{SETTINGS_CHANGED_EVENT, Settings, SettingsPatch};
use crate::windows;

/// Returns the current settings.
#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Settings {
    state.settings.get()
}

/// Applies a partial update, persists it and notifies all windows
/// (`settings://changed`). Returns the new settings.
#[tauri::command]
pub async fn settings_update(
    app: AppHandle,
    state: State<'_, AppState>,
    patch: SettingsPatch,
) -> Result<Settings, CommandError> {
    let before = state.settings.get();
    let (next, written) = state.settings.update(patch);
    if let Err(err) = &written {
        log::error!("could not save settings: {err}");
    }
    if next != before {
        if next.ui_scale != before.ui_scale {
            windows::apply_zoom_all(&app, next.ui_scale);
        }
        if next.audio_output_device != before.audio_output_device
            && let Err(err) = state.engine.set_device(next.audio_output_device.clone())
        {
            log::warn!("could not apply audio device from settings update: {err}");
        }
        if next.audio_volume != before.audio_volume
            && let Err(err) = state.engine.set_volume(next.audio_volume as f32 / 100.0)
        {
            log::warn!("could not apply audio volume from settings update: {err}");
        }
        if let Err(err) = app.emit(SETTINGS_CHANGED_EVENT, &next) {
            log::warn!("could not broadcast settings change: {err}");
        }
    }
    written.map(|()| next).map_err(CommandError::from)
}

/// Opens the settings window, or focuses it when it is already open.
// Async on purpose: creating a window from a sync command deadlocks on Windows.
#[tauri::command]
pub async fn settings_window_open(app: AppHandle) -> Result<(), CommandError> {
    windows::open_settings_window(&app).map_err(|err| CommandError::internal(err.to_string()))
}

/// Opens the stage window (karaoke, always dark, S08) or focuses it.
// Async for the same reason as `settings_window_open`.
#[tauri::command]
pub async fn stage_window_open(app: AppHandle) -> Result<(), CommandError> {
    windows::open_stage_window(&app).map_err(|err| CommandError::internal(err.to_string()))
}
