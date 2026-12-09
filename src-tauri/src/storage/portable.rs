//! Portable-mode detection (concept 4.1): a `portable.flag` file or a `data/`
//! directory next to the executable switches all storage to that folder.
//!
//! On macOS the executable lives inside `LWH.app/Contents/MacOS/`; there the
//! marker may also sit next to the `.app` bundle, which is where users see it.

use std::path::{Path, PathBuf};

/// Name of the marker file that enables portable mode.
pub const PORTABLE_FLAG: &str = "portable.flag";
/// Name of the data directory used in portable mode.
pub const PORTABLE_DATA_DIR: &str = "data";

/// Whether `dir` carries a portable marker.
pub fn is_portable_dir(dir: &Path) -> bool {
    dir.join(PORTABLE_FLAG).is_file() || dir.join(PORTABLE_DATA_DIR).is_dir()
}

/// Directories that may carry the portable marker for an executable at `exe`,
/// in order of precedence: the executable's own directory, then (for a macOS
/// bundle `X.app/Contents/MacOS/exe`) the directory containing `X.app`.
pub fn candidate_dirs(exe: &Path) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let Some(exe_dir) = exe.parent() else {
        return dirs;
    };
    dirs.push(exe_dir.to_path_buf());

    let bundle = exe_dir
        .parent()
        .filter(|_| exe_dir.file_name().is_some_and(|n| n == "MacOS"))
        .filter(|contents| contents.file_name().is_some_and(|n| n == "Contents"))
        .and_then(Path::parent)
        .filter(|app| app.extension().is_some_and(|ext| ext == "app"));
    if let Some(outside) = bundle.and_then(Path::parent) {
        dirs.push(outside.to_path_buf());
    }
    dirs
}

/// The portable root for an executable at `exe`, if any candidate directory
/// carries the marker. All data then lives under `<root>/data/`.
pub fn portable_root(exe: &Path) -> Option<PathBuf> {
    candidate_dirs(exe)
        .into_iter()
        .find(|dir| is_portable_dir(dir))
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

    #[test]
    fn plain_executable_has_one_candidate() {
        let dirs = candidate_dirs(Path::new("/opt/lwh/lwh"));
        assert_eq!(dirs, vec![PathBuf::from("/opt/lwh")]);
    }

    #[test]
    fn macos_bundle_also_checks_folder_next_to_app() {
        let dirs = candidate_dirs(Path::new("/Users/a/Music/LWH.app/Contents/MacOS/lwh"));
        assert_eq!(
            dirs,
            vec![
                PathBuf::from("/Users/a/Music/LWH.app/Contents/MacOS"),
                PathBuf::from("/Users/a/Music"),
            ]
        );
    }

    #[test]
    fn macos_like_path_without_app_extension_is_not_a_bundle() {
        let dirs = candidate_dirs(Path::new("/x/LWH/Contents/MacOS/lwh"));
        assert_eq!(dirs.len(), 1);
    }

    #[test]
    fn portable_root_prefers_exe_dir_then_bundle_parent() {
        let root = tempfile::tempdir().unwrap();
        let macos = root.path().join("LWH.app/Contents/MacOS");
        std::fs::create_dir_all(&macos).unwrap();
        let exe = macos.join("lwh");
        assert_eq!(portable_root(&exe), None);

        std::fs::write(root.path().join(PORTABLE_FLAG), "").unwrap();
        assert_eq!(portable_root(&exe), Some(root.path().to_path_buf()));

        std::fs::write(macos.join(PORTABLE_FLAG), "").unwrap();
        assert_eq!(portable_root(&exe), Some(macos));
    }
}
