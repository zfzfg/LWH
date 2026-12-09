//! Portable-mode detection (concept 4.1): a `portable.flag` file or a `data/`
//! directory next to the executable switches all storage to that folder.
//!
//! S02 builds `AppPaths` on top of this and adds the macOS `.app` bundle case.

use std::path::Path;

/// Name of the marker file that enables portable mode.
pub const PORTABLE_FLAG: &str = "portable.flag";
/// Name of the data directory used in portable mode.
pub const PORTABLE_DATA_DIR: &str = "data";

/// Whether `exe_dir` (the directory containing the executable) marks a portable install.
pub fn is_portable_dir(exe_dir: &Path) -> bool {
    exe_dir.join(PORTABLE_FLAG).is_file() || exe_dir.join(PORTABLE_DATA_DIR).is_dir()
}

/// Whether the running executable is a portable install. `false` if the
/// executable path cannot be determined.
pub fn is_portable_install() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(is_portable_dir))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_dir_is_not_portable() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!is_portable_dir(dir.path()));
    }

    #[test]
    fn flag_file_enables_portable() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(PORTABLE_FLAG), "").unwrap();
        assert!(is_portable_dir(dir.path()));
    }

    #[test]
    fn data_dir_enables_portable() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join(PORTABLE_DATA_DIR)).unwrap();
        assert!(is_portable_dir(dir.path()));
    }

    #[test]
    fn data_file_instead_of_dir_does_not_count() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(PORTABLE_DATA_DIR), "").unwrap();
        assert!(!is_portable_dir(dir.path()));
    }
}
