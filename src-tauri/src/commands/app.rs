//! App-level commands: diagnostics, folders, quitting, system appearance.

use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::error::CommandError;
use crate::state::AppState;
use crate::storage::paths::AppPathsInfo;
use crate::windows;

/// Operating system the app runs on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum Platform {
    /// Windows 10/11.
    Windows,
    /// macOS.
    Macos,
    /// Linux and other Unix desktops.
    Linux,
    /// Anything else (not a release target).
    Other,
}

impl Platform {
    /// Platform of the running binary.
    pub fn current() -> Self {
        Self::from_os(std::env::consts::OS)
    }

    fn from_os(os: &str) -> Self {
        match os {
            "windows" => Self::Windows,
            "macos" => Self::Macos,
            "linux" => Self::Linux,
            _ => Self::Other,
        }
    }
}

/// Basic facts about the running app, shown for diagnostics.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// App version (semver), from the bundle configuration.
    pub version: String,
    /// Operating system.
    pub platform: Platform,
    /// CPU architecture, e.g. `x86_64` or `aarch64`.
    pub arch: String,
    /// Whether the app runs in portable mode (data next to the executable).
    pub portable: bool,
    /// Storage locations (diagnostics only).
    pub paths: AppPathsInfo,
}

/// Returns version, platform, architecture, portable mode and storage paths.
#[tauri::command]
pub fn app_info(app: AppHandle, state: State<'_, AppState>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: Platform::current(),
        arch: std::env::consts::ARCH.to_owned(),
        portable: state.paths.portable,
        paths: state.paths.info(),
    }
}

/// Folders the user can open from the UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AppFolder {
    /// User data (settings live next to it in portable mode).
    Data,
    /// Log files.
    Logs,
}

/// Opens one of the app's folders in the system file manager. The frontend only
/// names the folder; the path never comes from the webview (plan §2.6).
#[tauri::command]
pub fn app_open_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    folder: AppFolder,
) -> Result<(), CommandError> {
    let path = match folder {
        // Portable users expect the whole `data/` folder, not one subfolder.
        AppFolder::Data if state.paths.portable => state
            .paths
            .config
            .parent()
            .unwrap_or(&state.paths.config)
            .to_path_buf(),
        AppFolder::Data => state.paths.data.clone(),
        AppFolder::Logs => state.paths.logs.clone(),
    };
    std::fs::create_dir_all(&path)
        .map_err(|e| CommandError::from(lwh_core::Error::io(&path, e)))?;
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|err| CommandError::internal(err.to_string()))
}

/// Quits the app; if unsaved changes exist, asks the main window to prompt first.
#[tauri::command]
pub fn app_quit(app: AppHandle, state: State<'_, AppState>) {
    if state.dirty.load(Ordering::Relaxed) && !state.allow_exit.load(Ordering::Relaxed) {
        windows::request_main_close_prompt(&app);
        return;
    }
    app_confirm_quit(app, state);
}

/// Exits the app unconditionally (after the user saved or discarded changes).
#[tauri::command]
pub fn app_confirm_quit(app: AppHandle, state: State<'_, AppState>) {
    log::info!("quit confirmed");
    state.allow_exit.store(true, Ordering::Relaxed);
    windows::save_main_window_state(&app);
    app.exit(0);
}

/// Returns and clears any `.lwh`/`.lwhz` path passed via CLI or OS file open at startup.
#[tauri::command]
pub fn app_take_pending_file(state: State<'_, AppState>) -> Option<String> {
    state
        .pending_open_file
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .take()
}

/// Accessibility preferences the webview cannot read itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SystemAppearance {
    /// "Reduce transparency" (macOS). `None` = unknown here; the frontend then
    /// relies on the `prefers-reduced-transparency` media query (WebView2).
    pub reduce_transparency: Option<bool>,
}

/// Reads accessibility preferences natively where WebKit does not expose them
/// (plan §3.2 Materials: WebKit lacks `prefers-reduced-transparency`).
#[tauri::command]
pub fn system_appearance() -> SystemAppearance {
    SystemAppearance {
        reduce_transparency: read_reduce_transparency(),
    }
}

#[cfg(target_os = "macos")]
fn read_reduce_transparency() -> Option<bool> {
    let output = std::process::Command::new("defaults")
        .args(["read", "com.apple.universalaccess", "reduceTransparency"])
        .output()
        .ok()?;
    // A missing key means the user never touched the switch: off.
    Some(output.status.success() && parse_defaults_bool(&String::from_utf8_lossy(&output.stdout)))
}

#[cfg(not(target_os = "macos"))]
fn read_reduce_transparency() -> Option<bool> {
    // Windows: WebView2 supports the media query. Linux desktops have no common
    // setting; LWH uses no translucent surfaces there anyway.
    None
}

/// Parses the output of `defaults read` for a boolean key.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_defaults_bool(text: &str) -> bool {
    matches!(text.trim(), "1" | "true" | "YES")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_known_operating_systems() {
        assert_eq!(Platform::from_os("windows"), Platform::Windows);
        assert_eq!(Platform::from_os("macos"), Platform::Macos);
        assert_eq!(Platform::from_os("linux"), Platform::Linux);
        assert_eq!(Platform::from_os("freebsd"), Platform::Other);
    }

    #[test]
    fn platform_serializes_lowercase() {
        assert_eq!(serde_json::to_value(Platform::Macos).unwrap(), "macos");
    }

    #[test]
    fn folder_deserializes_camel_case() {
        let folder: AppFolder = serde_json::from_str("\"logs\"").unwrap();
        assert_eq!(folder, AppFolder::Logs);
    }

    #[test]
    fn parses_defaults_output() {
        assert!(parse_defaults_bool("1\n"));
        assert!(!parse_defaults_bool("0\n"));
        assert!(!parse_defaults_bool(""));
    }
}
