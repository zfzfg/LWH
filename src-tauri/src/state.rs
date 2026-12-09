//! Shared application state, managed by Tauri.

use crate::storage::{paths::AppPaths, settings::SettingsStore};

/// State available to every command via `tauri::State<AppState>`.
#[derive(Debug)]
pub struct AppState {
    /// Resolved storage locations.
    pub paths: AppPaths,
    /// Persisted settings.
    pub settings: SettingsStore,
}
