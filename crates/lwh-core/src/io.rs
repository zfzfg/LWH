//! File helpers shared by everything that persists user data.
//!
//! Settings (S02), project files and recovery snapshots (S09) must never leave a
//! half-written file behind (plan §2.6), so they all go through [`write_atomic`].

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::{Error, Result};

/// Suffix of the temporary file written next to the target.
const TEMP_SUFFIX: &str = "tmp";

/// Path of the temporary sibling used by [`write_atomic`] for `path`.
fn temp_path(path: &Path) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".");
    name.push(TEMP_SUFFIX);
    path.with_file_name(name)
}

/// Writes `contents` to `path` atomically: the data goes to a temporary sibling
/// file, is flushed to disk and then renamed over the target. Readers see either
/// the old or the new file, never a partial one. Missing parent directories are
/// created.
pub fn write_atomic(path: &Path, contents: &[u8]) -> Result<()> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| Error::io(parent, e))?;
    }
    let temp = temp_path(path);
    let result = write_and_sync(&temp, contents).and_then(|()| {
        // `rename` replaces an existing target on all supported platforms.
        fs::rename(&temp, path).map_err(|e| Error::io(path, e))
    });
    if result.is_err() {
        // Best effort: do not leave stray temp files behind.
        let _ = fs::remove_file(&temp);
    }
    result
}

fn write_and_sync(temp: &Path, contents: &[u8]) -> Result<()> {
    let mut file: File = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(temp)
        .map_err(|e| Error::io(temp, e))?;
    file.write_all(contents).map_err(|e| Error::io(temp, e))?;
    file.sync_all().map_err(|e| Error::io(temp, e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_new_file_and_creates_parents() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested/deeper/settings.json");
        write_atomic(&path, b"{}").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"{}");
    }

    #[test]
    fn replaces_existing_file_without_leaving_temp() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, b"old").unwrap();
        write_atomic(&path, b"new").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"new");
        assert!(!temp_path(&path).exists());
    }

    #[test]
    fn temp_file_sits_next_to_target() {
        let path = Path::new("/data/config/settings.json");
        assert_eq!(temp_path(path), Path::new("/data/config/settings.json.tmp"));
    }

    #[test]
    fn failure_reports_io_error_with_path() {
        let dir = tempfile::tempdir().unwrap();
        // The target is an existing directory: rename onto it must fail.
        let target = dir.path().join("occupied");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("child"), b"x").unwrap();
        let err = write_atomic(&target, b"data").unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::Io);
        assert!(!temp_path(&target).exists());
    }
}
