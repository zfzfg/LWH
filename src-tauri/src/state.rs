//! Shared application state, managed by Tauri.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use lwh_core::audio::ImportedAudio;

use crate::ai::service::AiService;
use crate::audio::AudioEngine;
use crate::storage::{paths::AppPaths, recent::RecentStore, settings::SettingsStore};

/// In-memory imported audio and cancellation state for the active import.
#[derive(Debug, Default)]
pub struct AudioStore {
    imported: Mutex<Option<Arc<ImportedAudio>>>,
    active_cancel: Mutex<Option<Arc<AtomicBool>>>,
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
        true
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
