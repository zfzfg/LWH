//! Recent projects list (max 10, persisted in `config/recent-projects.json`).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use specta::Type;

/// Maximum number of entries kept in the recent-projects list (plan S09).
pub const MAX_RECENT_PROJECTS: usize = 10;

/// Name of the event emitted when the recent-projects list changes.
pub const RECENTS_CHANGED_EVENT: &str = "recents://changed";

/// One entry in the recent-projects list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecentProjectEntry {
    /// Absolute path to the `.lwh` project file.
    pub path: String,
    /// Display title of the project at the time it was last opened or saved.
    pub title: String,
    /// Last modification timestamp (ISO 8601 UTC).
    pub modified_at: String,
    /// Whether the file still exists on disk when listed (not persisted).
    #[serde(default)]
    pub exists: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedRecentEntry {
    path: String,
    title: String,
    modified_at: String,
}

fn same_path(a: &str, b: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        a.eq_ignore_ascii_case(b)
    }
    #[cfg(not(target_os = "windows"))]
    {
        a == b
    }
}

/// Reads recent entries from `path`, returning an empty list if missing or unreadable.
pub fn load_recent_entries(path: &Path) -> Vec<RecentProjectEntry> {
    let Ok(bytes) = std::fs::read(path) else {
        return Vec::new();
    };
    let Ok(raw) = serde_json::from_slice::<Vec<PersistedRecentEntry>>(&bytes) else {
        return Vec::new();
    };
    raw.into_iter()
        .take(MAX_RECENT_PROJECTS)
        .map(|item| RecentProjectEntry {
            exists: Path::new(&item.path).is_file(),
            path: item.path,
            title: item.title,
            modified_at: item.modified_at,
        })
        .collect()
}

fn save_recent_entries(path: &Path, entries: &[RecentProjectEntry]) -> lwh_core::Result<()> {
    let persisted: Vec<PersistedRecentEntry> = entries
        .iter()
        .take(MAX_RECENT_PROJECTS)
        .map(|item| PersistedRecentEntry {
            path: item.path.clone(),
            title: item.title.clone(),
            modified_at: item.modified_at.clone(),
        })
        .collect();
    let json = serde_json::to_vec_pretty(&persisted)
        .map_err(|e| lwh_core::Error::InvalidArgument(e.to_string()))?;
    lwh_core::io::write_atomic(path, &json)
}

/// Thread-safe store managing the recent-projects list on disk.
#[derive(Debug)]
pub struct RecentStore {
    path: PathBuf,
    entries: Mutex<Vec<RecentProjectEntry>>,
}

impl RecentStore {
    /// Creates a store backed by `path` and loads existing entries.
    pub fn load(path: PathBuf) -> Self {
        let initial = load_recent_entries(&path);
        Self {
            path,
            entries: Mutex::new(initial),
        }
    }

    /// Returns the list with fresh `exists` status for each path.
    pub fn list(&self) -> Vec<RecentProjectEntry> {
        let mut guard = self
            .entries
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        for item in guard.iter_mut() {
            item.exists = Path::new(&item.path).is_file();
        }
        guard.clone()
    }

    /// Moves `path` to the front (or inserts it), truncates to 10, and saves.
    pub fn record(
        &self,
        path: String,
        title: String,
        modified_at: String,
    ) -> lwh_core::Result<Vec<RecentProjectEntry>> {
        let mut guard = self
            .entries
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.retain(|item| !same_path(&item.path, &path));
        guard.insert(
            0,
            RecentProjectEntry {
                exists: Path::new(&path).is_file(),
                path,
                title,
                modified_at,
            },
        );
        guard.truncate(MAX_RECENT_PROJECTS);
        save_recent_entries(&self.path, &guard)?;
        Ok(guard.clone())
    }

    /// Clears all recent entries and persists the empty list.
    pub fn clear(&self) -> lwh_core::Result<Vec<RecentProjectEntry>> {
        let mut guard = self
            .entries
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.clear();
        save_recent_entries(&self.path, &guard)?;
        Ok(Vec::new())
    }

    /// Removes the entry for `path` (if present), persists the remaining
    /// list and returns it with fresh `exists` flags. An unknown path is a
    /// no-op.
    pub fn remove(&self, path: &str) -> lwh_core::Result<Vec<RecentProjectEntry>> {
        let mut guard = self
            .entries
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard.retain(|item| !same_path(&item.path, path));
        for item in guard.iter_mut() {
            item.exists = Path::new(&item.path).is_file();
        }
        save_recent_entries(&self.path, &guard)?;
        Ok(guard.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn record_deduplicates_moves_to_front_and_caps_at_ten() {
        let dir = tempfile::tempdir().unwrap();
        let store_path = dir.path().join("recent.json");
        let existing_file = dir.path().join("song-1.lwh");
        std::fs::write(&existing_file, b"{}").unwrap();

        let store = RecentStore::load(store_path.clone());
        for i in 0..12 {
            let p = if i == 1 {
                existing_file.display().to_string()
            } else {
                dir.path()
                    .join(format!("song-{i}.lwh"))
                    .display()
                    .to_string()
            };
            store
                .record(p, format!("Song {i}"), format!("2026-12-10T00:{i:02}:00Z"))
                .unwrap();
        }
        let list = store.list();
        assert_eq!(list.len(), 10);
        assert_eq!(list[0].title, "Song 11");

        // Recording an already-present item moves it to index 0 without duplicating.
        let p1 = existing_file.display().to_string();
        store
            .record(
                p1.clone(),
                "Song 1 Updated".into(),
                "2026-12-10T01:00:00Z".into(),
            )
            .unwrap();
        let list = store.list();
        assert_eq!(list.len(), 10);
        assert_eq!(list[0].path, p1);
        assert!(list[0].exists);
        assert!(!list[1].exists);

        store.clear().unwrap();
        assert!(store.list().is_empty());
        assert!(RecentStore::load(store_path).list().is_empty());
    }

    fn store_with_three(dir: &tempfile::TempDir) -> (RecentStore, PathBuf) {
        let store_path = dir.path().join("recent.json");
        let store = RecentStore::load(store_path.clone());
        for (path, title) in [
            ("/songs/alpha.lwh", "Alpha"),
            ("/songs/beta.lwh", "Beta"),
            ("/songs/gamma.lwh", "Gamma"),
        ] {
            store
                .record(path.into(), title.into(), "2026-12-10T08:00:00Z".into())
                .unwrap();
        }
        (store, store_path)
    }

    #[test]
    fn remove_deletes_middle_entry_and_persists() {
        let dir = tempfile::tempdir().unwrap();
        let (store, store_path) = store_with_three(&dir);
        // Order is Gamma, Beta, Alpha – Beta is the middle entry.
        let remaining = store.remove("/songs/beta.lwh").unwrap();
        assert_eq!(remaining.len(), 2);
        assert_eq!(remaining[0].title, "Gamma");
        assert_eq!(remaining[1].title, "Alpha");

        let reloaded = RecentStore::load(store_path);
        assert_eq!(reloaded.list().len(), 2);
        assert!(reloaded.list().iter().all(|item| item.title != "Beta"));
    }

    #[test]
    fn remove_unknown_path_is_noop() {
        let dir = tempfile::tempdir().unwrap();
        let (store, store_path) = store_with_three(&dir);
        let remaining = store.remove("/songs/unknown.lwh").unwrap();
        assert_eq!(remaining.len(), 3);
        assert_eq!(RecentStore::load(store_path).list().len(), 3);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn remove_matches_path_case_insensitively_on_windows() {
        let dir = tempfile::tempdir().unwrap();
        let store_path = dir.path().join("recent.json");
        let store = RecentStore::load(store_path.clone());
        store
            .record(
                r"C:\Songs\Alpha.lwh".into(),
                "Alpha".into(),
                "2026-12-10T08:00:00Z".into(),
            )
            .unwrap();
        let remaining = store.remove(r"c:\songs\alpha.lwh").unwrap();
        assert!(remaining.is_empty());
        assert!(RecentStore::load(store_path).list().is_empty());
    }
}
