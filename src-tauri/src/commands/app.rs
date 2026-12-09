//! App-level commands.

use serde::Serialize;
use specta::Type;

use crate::storage::portable;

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
}

/// Returns version, platform, architecture and portable mode.
#[tauri::command]
pub fn app_info(app: tauri::AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: Platform::current(),
        arch: std::env::consts::ARCH.to_owned(),
        portable: portable::is_portable_install(),
    }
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
}
