//! `AppPaths` (plan D20): every place LWH writes to, resolved once at startup.
//!
//! Installed: the OS-standard app directories. Portable (`portable.flag` or a
//! `data/` folder next to the executable): everything below `<root>/data/`,
//! including the webview profile, so nothing lands in the user profile.

use std::path::{Path, PathBuf};

use serde::Serialize;
use specta::Type;

use super::portable::{self, PORTABLE_DATA_DIR};

/// OS-standard directories as reported by Tauri's path resolver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OsDirs {
    /// App config directory (e.g. `%APPDATA%\<identifier>`).
    pub config: PathBuf,
    /// App data directory.
    pub data: PathBuf,
    /// App cache directory.
    pub cache: PathBuf,
    /// App log directory.
    pub logs: PathBuf,
}

/// Resolved storage locations.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppPaths {
    /// Whether the app runs in portable mode.
    pub portable: bool,
    /// `settings.json` and other small configuration files.
    pub config: PathBuf,
    /// User data such as the user lexicon (S10).
    pub data: PathBuf,
    /// Regenerable data: analysis cache (S05), peaks.
    pub cache: PathBuf,
    /// Log files.
    pub logs: PathBuf,
    /// Autosave snapshots (S09).
    pub recovery: PathBuf,
    /// Webview profile directory. `None` = the webview's default location.
    pub webview: Option<PathBuf>,
}

impl AppPaths {
    /// Resolves the paths for an executable at `exe`. Pure apart from checking
    /// the portable marker on disk, so it can be tested with temporary folders.
    pub fn resolve(exe: &Path, os: OsDirs) -> Self {
        match portable::portable_root(exe) {
            Some(root) => Self::portable_at(&root),
            None => Self::installed(os),
        }
    }

    /// Portable layout below `<root>/data/`.
    pub fn portable_at(root: &Path) -> Self {
        let base = root.join(PORTABLE_DATA_DIR);
        Self {
            portable: true,
            config: base.join("config"),
            data: base.join("user"),
            cache: base.join("cache"),
            logs: base.join("logs"),
            recovery: base.join("recovery"),
            webview: Some(base.join("webview")),
        }
    }

    /// Installed layout in the OS-standard directories.
    pub fn installed(os: OsDirs) -> Self {
        Self {
            portable: false,
            recovery: os.data.join("recovery"),
            config: os.config,
            data: os.data,
            cache: os.cache,
            logs: os.logs,
            webview: None,
        }
    }

    /// Path of the settings file.
    pub fn settings_file(&self) -> PathBuf {
        self.config.join("settings.json")
    }

    /// Path of the user pronunciation dictionary (S10).
    pub fn user_lexicon_file(&self) -> PathBuf {
        self.data.join("user-lexicon.json")
    }

    /// Path of the portable-mode AI key file (S12 opt-in, unencrypted).
    pub fn ai_keys_file(&self) -> PathBuf {
        self.data.join("ai-keys.json")
    }

    /// Folder of downloaded analysis models (S14): `<data>/models/` – in
    /// portable mode below `data/` next to the executable, never bundled.
    pub fn models_dir(&self) -> PathBuf {
        self.data.join("models")
    }

    /// Path of the recent-projects list (S09).
    pub fn recent_projects_file(&self) -> PathBuf {
        self.config.join("recent-projects.json")
    }

    /// Takes folder for an unsaved project (S13): `<data>/takes/<project-id>/`
    /// with the id sanitized to a single path segment.
    pub fn takes_dir_for_project(&self, project_id: &str) -> PathBuf {
        let segment: String = project_id
            .chars()
            .map(|c| {
                if c.is_control()
                    || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
                {
                    '-'
                } else {
                    c
                }
            })
            .take(80)
            .collect();
        let segment = segment.trim().trim_matches('.');
        let segment = if segment.is_empty() {
            "project"
        } else {
            segment
        };
        self.data.join("takes").join(segment)
    }

    /// Creates all directories. Errors are returned per directory so a
    /// read-only location degrades gracefully instead of aborting the start.
    pub fn ensure_dirs(&self) -> Vec<(PathBuf, std::io::Error)> {
        let mut dirs = vec![
            &self.config,
            &self.data,
            &self.cache,
            &self.logs,
            &self.recovery,
        ];
        if let Some(webview) = &self.webview {
            dirs.push(webview);
        }
        dirs.into_iter()
            .filter_map(|dir| std::fs::create_dir_all(dir).err().map(|e| (dir.clone(), e)))
            .collect()
    }

    /// Diagnostic view for `app_info`.
    pub fn info(&self) -> AppPathsInfo {
        let show = |p: &Path| p.display().to_string();
        AppPathsInfo {
            config: show(&self.config),
            data: show(&self.data),
            cache: show(&self.cache),
            logs: show(&self.logs),
            recovery: show(&self.recovery),
        }
    }
}

/// Storage locations as strings, for diagnostics in the UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AppPathsInfo {
    /// Configuration directory.
    pub config: String,
    /// User data directory.
    pub data: String,
    /// Cache directory.
    pub cache: String,
    /// Log directory.
    pub logs: String,
    /// Autosave directory.
    pub recovery: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::portable::PORTABLE_FLAG;

    fn os_dirs(root: &Path) -> OsDirs {
        OsDirs {
            config: root.join("roaming/lwh"),
            data: root.join("roaming/lwh-data"),
            cache: root.join("local/lwh/cache"),
            logs: root.join("local/lwh/logs"),
        }
    }

    #[test]
    fn installed_uses_os_dirs_and_default_webview() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("app/lwh.exe");
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        let paths = AppPaths::resolve(&exe, os_dirs(tmp.path()));
        assert!(!paths.portable);
        assert_eq!(paths.config, tmp.path().join("roaming/lwh"));
        assert_eq!(paths.recovery, tmp.path().join("roaming/lwh-data/recovery"));
        assert_eq!(paths.webview, None);
        assert_eq!(
            paths.settings_file(),
            tmp.path().join("roaming/lwh/settings.json")
        );
    }

    #[test]
    fn portable_flag_moves_everything_below_data() {
        let tmp = tempfile::tempdir().unwrap();
        let app_dir = tmp.path().join("LWH-portable");
        std::fs::create_dir_all(&app_dir).unwrap();
        std::fs::write(app_dir.join(PORTABLE_FLAG), "").unwrap();
        let paths = AppPaths::resolve(&app_dir.join("lwh.exe"), os_dirs(tmp.path()));

        assert!(paths.portable);
        let base = app_dir.join("data");
        for dir in [
            &paths.config,
            &paths.data,
            &paths.cache,
            &paths.logs,
            &paths.recovery,
        ] {
            assert!(
                dir.starts_with(&base),
                "{} not below {}",
                dir.display(),
                base.display()
            );
        }
        assert_eq!(paths.webview, Some(base.join("webview")));
    }

    #[test]
    fn ensure_dirs_creates_all_portable_dirs() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = AppPaths::portable_at(tmp.path());
        assert!(paths.ensure_dirs().is_empty());
        for dir in ["config", "user", "cache", "logs", "recovery", "webview"] {
            assert!(tmp.path().join("data").join(dir).is_dir(), "{dir} missing");
        }
    }

    #[test]
    fn ensure_dirs_reports_failures_instead_of_panicking() {
        let tmp = tempfile::tempdir().unwrap();
        // A file where the `data` folder should be makes every subdirectory fail.
        std::fs::write(tmp.path().join("data"), "").unwrap();
        let failures = AppPaths::portable_at(tmp.path()).ensure_dirs();
        assert_eq!(failures.len(), 6);
    }

    #[test]
    fn info_lists_paths_as_strings() {
        let paths = AppPaths::portable_at(Path::new("/p"));
        let info = paths.info();
        assert!(info.logs.ends_with("logs"));
        assert!(info.config.contains("data"));
    }
}
