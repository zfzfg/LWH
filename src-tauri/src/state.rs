//! Shared application state, managed by Tauri.

use std::collections::HashMap;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use lwh_core::audio::ImportedAudio;

use crate::ai::service::AiService;
use crate::audio::AudioEngine;
use crate::storage::{paths::AppPaths, recent::RecentStore, settings::SettingsStore};

/// Stereo 48 kHz PCM prepared for the karaoke video export, keyed by the
/// source audio hash so a newly imported beat never reuses stale samples.
#[derive(Debug, Clone)]
pub struct ExportPcm {
    /// Interleaved stereo `f32` samples at 48 kHz.
    pub samples: Vec<f32>,
    /// Frame count (`samples.len() / 2`).
    pub frames: u64,
    /// BLAKE3 hash of the imported audio these samples were built from.
    pub source_hash: String,
}

/// In-memory imported audio and cancellation state for the active import.
#[derive(Debug, Default)]
pub struct AudioStore {
    imported: Mutex<Option<Arc<ImportedAudio>>>,
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
    export_pcm: Mutex<Option<Arc<ExportPcm>>>,
}

impl AudioStore {
    /// Cancels any previous in-flight import and issues a fresh cancellation token.
    pub fn begin_import(&self) -> Arc<AtomicBool> {
        let mut guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::Relaxed);
        }
        let next = Arc::new(AtomicBool::new(false));
        *guard = Some(Arc::clone(&next));
        next
    }

    /// Requests cancellation of the currently running import, if any.
    pub fn cancel_import(&self) {
        let guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(token) = guard.as_ref() {
            token.store(true, Ordering::Relaxed);
        }
    }

    /// Commits `imported` if `token` is still the active uncancelled import.
    pub fn finish_import(&self, token: &Arc<AtomicBool>, imported: Arc<ImportedAudio>) -> bool {
        let mut cancel_guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let is_current = cancel_guard
            .as_ref()
            .is_some_and(|cur| Arc::ptr_eq(cur, token));
        if !is_current || token.load(Ordering::Relaxed) {
            return false;
        }
        *cancel_guard = None;
        let mut audio_guard = self
            .imported
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        *audio_guard = Some(imported);
        // A new beat invalidates any PCM prepared for the previous one.
        *self
            .export_pcm
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = None;
        true
    }

    /// Returns the cached video-export PCM, if prepared for the current beat.
    pub fn export_pcm(&self) -> Option<Arc<ExportPcm>> {
        let imported = self.imported()?;
        let cached = self
            .export_pcm
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()?;
        (cached.source_hash == imported.hash).then_some(cached)
    }

    /// Caches freshly prepared video-export PCM.
    pub fn set_export_pcm(&self, pcm: ExportPcm) {
        *self
            .export_pcm
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Arc::new(pcm));
    }

    /// Clears `token` on failure or cancellation if it is still the active import.
    pub fn abort_import(&self, token: &Arc<AtomicBool>) {
        let mut cancel_guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if cancel_guard
            .as_ref()
            .is_some_and(|cur| Arc::ptr_eq(cur, token))
        {
            *cancel_guard = None;
        }
    }

    /// Returns the currently loaded audio, if any.
    pub fn imported(&self) -> Option<Arc<ImportedAudio>> {
        self.imported
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }
}

/// One in-progress chunked file export (karaoke video): bytes land in a
/// temporary sibling of the destination and only become the destination on
/// `finish`, so a cancelled export never leaves a half-written video behind.
#[derive(Debug)]
struct PendingFileExport {
    dest: PathBuf,
    tmp: PathBuf,
    file: File,
}

/// Chunked file exports for the karaoke video export (begin/append/finish).
#[derive(Debug, Default)]
pub struct VideoExportFiles {
    pending: Mutex<HashMap<String, PendingFileExport>>,
    counter: AtomicU64,
}

impl VideoExportFiles {
    fn next_token(&self) -> String {
        let count = self.counter.fetch_add(1, Ordering::Relaxed);
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        format!("{nanos:x}-{count:x}")
    }

    /// Starts a chunked export to `dest`; returns its token.
    pub fn begin(&self, dest: &Path) -> lwh_core::Result<String> {
        let token = self.next_token();
        let file_name = dest
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("export.mp4");
        let tmp_name = format!("{file_name}.part-{token}");
        let tmp = match dest.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => parent.join(&tmp_name),
            _ => PathBuf::from(&tmp_name),
        };
        let file = File::create(&tmp).map_err(|err| lwh_core::Error::io(tmp.clone(), err))?;
        self.pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(
                token.clone(),
                PendingFileExport {
                    dest: dest.to_path_buf(),
                    tmp,
                    file,
                },
            );
        Ok(token)
    }

    /// Appends one chunk to the export under `token`.
    pub fn append(&self, token: &str, bytes: &[u8]) -> lwh_core::Result<()> {
        let mut guard = self
            .pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let pending = guard
            .get_mut(token)
            .ok_or_else(|| lwh_core::Error::InvalidArgument("unknown export token".into()))?;
        pending
            .file
            .write_all(bytes)
            .map_err(|err| lwh_core::Error::io(pending.tmp.clone(), err))
    }

    /// Finishes the export: flushes and renames the temp file onto the destination.
    pub fn finish(&self, token: &str) -> lwh_core::Result<()> {
        let pending = self
            .pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(token)
            .ok_or_else(|| lwh_core::Error::InvalidArgument("unknown export token".into()))?;
        let PendingFileExport { dest, tmp, file } = pending;
        file.sync_all()
            .map_err(|err| lwh_core::Error::io(tmp.clone(), err))?;
        drop(file);
        std::fs::rename(&tmp, &dest).map_err(|err| {
            let _ = std::fs::remove_file(&tmp);
            lwh_core::Error::io(dest.clone(), err)
        })
    }

    /// Aborts the export and removes its temp file (idempotent for unknown tokens).
    pub fn abort(&self, token: &str) {
        let pending = self
            .pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(token);
        if let Some(pending) = pending {
            drop(pending.file);
            let _ = std::fs::remove_file(&pending.tmp);
        }
    }
}

/// Cancellation state for the active grid analysis (plan S05).
#[derive(Debug, Default)]
pub struct AnalysisStore {
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
}

impl AnalysisStore {
    /// Cancels any previous in-flight analysis and issues a fresh token.
    pub fn begin(&self) -> Arc<AtomicBool> {
        let mut guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::Relaxed);
        }
        let next = Arc::new(AtomicBool::new(false));
        *guard = Some(Arc::clone(&next));
        next
    }

    /// Requests cancellation of the currently running analysis, if any.
    pub fn cancel(&self) {
        let guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(token) = guard.as_ref() {
            token.store(true, Ordering::Relaxed);
        }
    }

    /// Clears `token` on success if it is still the active analysis.
    pub fn finish(&self, token: &Arc<AtomicBool>) -> bool {
        let mut guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let is_current = guard.as_ref().is_some_and(|cur| Arc::ptr_eq(cur, token));
        if !is_current || token.load(Ordering::Relaxed) {
            return false;
        }
        *guard = None;
        true
    }

    /// Clears `token` on failure/cancellation if it is still active.
    pub fn abort(&self, token: &Arc<AtomicBool>) {
        let mut guard = self
            .active_cancel
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if guard.as_ref().is_some_and(|cur| Arc::ptr_eq(cur, token)) {
            *guard = None;
        }
    }
}

/// State available to every command via `tauri::State<AppState>`.
#[derive(Debug)]
pub struct AppState {
    /// Resolved storage locations.
    pub paths: AppPaths,
    /// Persisted settings.
    pub settings: SettingsStore,
    /// Recent projects list (`recent-projects.json`, S09).
    pub recents: RecentStore,
    /// Currently imported audio & cancellation token.
    pub audio: AudioStore,
    /// Grid-analysis cancellation token.
    pub analysis: AnalysisStore,
    /// Dedicated cpal playback engine (shared with the recorder watcher, S13).
    pub engine: Arc<AudioEngine>,
    /// In-progress chunked video exports (begin/append/finish).
    pub video_exports: VideoExportFiles,
    /// Microphone recorder for scratch takes (S13).
    pub recorder: crate::audio::Recorder,
    /// AI provider HTTP service and cancellation tokens (S12).
    pub ai: AiService,
    /// Model downloads of the precise (ML) analysis (S14).
    pub ml: crate::ml::MlStore,
    /// Whether the main window currently holds unsaved changes (S09).
    pub dirty: AtomicBool,
    /// Set once the user confirmed quitting or there are no unsaved changes.
    pub allow_exit: AtomicBool,
    /// File path passed via CLI / OS file association before the UI subscribed.
    pub pending_open_file: Mutex<Option<String>>,
}
