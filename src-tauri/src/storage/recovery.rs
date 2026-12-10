//! Autosave recovery snapshots stored under `AppPaths::recovery` (plan S09).

use std::path::{Path, PathBuf};

use lwh_core::project::Project;
use serde::{Deserialize, Serialize};
use specta::Type;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

/// Persisted recovery snapshot of unsaved work on a project.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoverySnapshot {
    /// Full project state at the time of the snapshot.
    pub project: Project,
    /// Original `.lwh` path if the project had already been saved on disk.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    /// UTC timestamp when the snapshot was written (ISO 8601).
    pub saved_at: String,
}

/// Summary entry shown on the welcome screen for non-modal recovery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryEntry {
    /// Project ID (`project.id`).
    pub id: String,
    /// Project title (`project.meta.title`).
    pub title: String,
    /// Original `.lwh` path if the project had been saved before.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_path: Option<String>,
    /// UTC timestamp of the snapshot (ISO 8601).
    pub saved_at: String,
}

fn sanitize_id(id: &str) -> String {
    let clean: String = id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() {
        "project".into()
    } else {
        clean
    }
}

fn snapshot_path(recovery_dir: &Path, id: &str) -> PathBuf {
    recovery_dir.join(format!("{}.recovery.json", sanitize_id(id)))
}

fn now_utc_iso() -> String {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .unwrap_or_else(|_| "1970-01-01T00:00:00Z".into())
}

/// Atomically writes a recovery snapshot for `project` into `recovery_dir`.
pub fn save_snapshot(
    recovery_dir: &Path,
    project: &Project,
    file_path: Option<String>,
) -> lwh_core::Result<()> {
    lwh_core::project::validate_project(project)?;
    let snapshot = RecoverySnapshot {
        project: project.clone(),
        file_path,
        saved_at: now_utc_iso(),
    };
    let bytes = serde_json::to_vec(&snapshot)
        .map_err(|e| lwh_core::Error::InvalidProject(e.to_string()))?;
    lwh_core::io::write_atomic(&snapshot_path(recovery_dir, &project.id), &bytes)
}

/// Lists available recovery snapshots, newest first. Corrupt files are skipped.
pub fn list_snapshots(recovery_dir: &Path) -> Vec<RecoveryEntry> {
    let Ok(entries) = std::fs::read_dir(recovery_dir) else {
        return Vec::new();
    };
    let mut out: Vec<RecoveryEntry> = entries
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .file_name()
                .to_str()
                .is_some_and(|name| name.ends_with(".recovery.json"))
        })
        .filter_map(|entry| {
            let bytes = std::fs::read(entry.path()).ok()?;
            let snap = serde_json::from_slice::<RecoverySnapshot>(&bytes).ok()?;
            lwh_core::project::validate_project(&snap.project).ok()?;
            Some(RecoveryEntry {
                id: snap.project.id,
                title: snap.project.meta.title,
                file_path: snap.file_path,
                saved_at: snap.saved_at,
            })
        })
        .collect();
    out.sort_by(|a, b| b.saved_at.cmp(&a.saved_at));
    out
}

/// Loads and validates the recovery snapshot for `id`.
pub fn load_snapshot(recovery_dir: &Path, id: &str) -> lwh_core::Result<RecoverySnapshot> {
    let path = snapshot_path(recovery_dir, id);
    let bytes = std::fs::read(&path).map_err(|e| lwh_core::Error::io(&path, e))?;
    let snap: RecoverySnapshot = serde_json::from_slice(&bytes)
        .map_err(|e| lwh_core::Error::InvalidProject(format!("corrupt recovery snapshot: {e}")))?;
    lwh_core::project::validate_project(&snap.project)?;
    Ok(snap)
}

/// Deletes the recovery snapshot for `id` (succeeds if already absent).
pub fn discard_snapshot(recovery_dir: &Path, id: &str) -> lwh_core::Result<()> {
    let path = snapshot_path(recovery_dir, id);
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(lwh_core::Error::io(&path, err)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lwh_core::project::{
        Grid, GridSource, PROJECT_SCHEMA_VERSION, ProjectAudio, ProjectMeta, Section, SectionKind,
        SongLanguage,
    };

    fn test_project(id: &str, title: &str) -> Project {
        Project {
            schema_version: PROJECT_SCHEMA_VERSION,
            id: id.into(),
            meta: ProjectMeta {
                title: title.into(),
                artist: None,
                song_language: SongLanguage::De,
                mood: None,
                theme: None,
                keywords: vec![],
                created_at: "2026-12-10T00:00:00Z".into(),
                modified_at: "2026-12-10T00:00:00Z".into(),
            },
            audio: ProjectAudio {
                path: "beat.mp3".into(),
                relative_path: None,
                file_name: "beat.mp3".into(),
                hash: "blake3:123".into(),
                duration_sec: 120.0,
                sample_rate: 44_100,
                channels: 2,
            },
            grid: Some(Grid {
                bpm: 92.0,
                beats_per_bar: 4,
                beat_unit: 4,
                first_downbeat_sec: 0.0,
                source: GridSource::Manual,
                locked: false,
                tempo_segments: vec![],
            }),
            sections: vec![Section {
                id: "s1".into(),
                kind: SectionKind::Verse,
                name: "Strophe 1".into(),
                start_bar: 0,
                bar_count: 8,
                bars_per_line: 1.0,
                lyrics: "Zeile eins".into(),
                timing: vec![],
            }],
            notes: "Idee".into(),
            orphaned_lyrics: vec![],
            takes: vec![],
            ui: None,
        }
    }

    #[test]
    fn saves_lists_loads_and_discards_recovery_snapshots() {
        let dir = tempfile::tempdir().unwrap();
        let proj = test_project("proj-1", "Nachtschicht");
        save_snapshot(dir.path(), &proj, Some("/songs/nacht.lwh".into())).unwrap();
        // Corrupt unrelated file is ignored gracefully.
        std::fs::write(dir.path().join("broken.recovery.json"), b"{bad").unwrap();

        let list = list_snapshots(dir.path());
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "proj-1");
        assert_eq!(list[0].title, "Nachtschicht");
        assert_eq!(list[0].file_path.as_deref(), Some("/songs/nacht.lwh"));

        let loaded = load_snapshot(dir.path(), "proj-1").unwrap();
        assert_eq!(loaded.project, proj);

        discard_snapshot(dir.path(), "proj-1").unwrap();
        assert!(list_snapshots(dir.path()).is_empty());
        // Discarding again is a no-op.
        discard_snapshot(dir.path(), "proj-1").unwrap();
    }
}
