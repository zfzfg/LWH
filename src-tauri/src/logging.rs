//! Logging (plan S02): one log file in `AppPaths::logs` with rotation; debug
//! builds also log to stdout. The frontend forwards its logs through
//! `@tauri-apps/plugin-log`.

use tauri::{AppHandle, Runtime};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

use crate::storage::paths::AppPaths;

/// Base name of the log file (`lwh.log`).
pub const LOG_FILE_NAME: &str = "lwh";
/// Rotate after 2 MiB, keep the five most recent files.
const MAX_FILE_SIZE: u128 = 2 * 1024 * 1024;
const KEEP_FILES: usize = 5;

/// Registers the log plugin with targets derived from `paths`.
pub fn init<R: Runtime>(app: &AppHandle<R>, paths: &AppPaths) -> tauri::Result<()> {
    let level = if cfg!(debug_assertions) {
        log::LevelFilter::Debug
    } else {
        log::LevelFilter::Info
    };
    let mut builder = tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::Folder {
            path: paths.logs.clone(),
            file_name: Some(LOG_FILE_NAME.to_owned()),
        }))
        .level(level)
        // Webview/windowing internals are chatty at debug level.
        .level_for("tao", log::LevelFilter::Info)
        .level_for("wry", log::LevelFilter::Info)
        // Local time: users compare log lines with what they saw on screen.
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .max_file_size(MAX_FILE_SIZE)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP_FILES));
    if cfg!(debug_assertions) {
        builder = builder.target(Target::new(TargetKind::Stdout));
    }
    app.plugin(builder.build())
}
