//! Update commands (plan S15): check, signed download + install, portable
//! download link and release notes. The webview never passes URLs; every
//! address is derived in Rust from the configured updater endpoint.

use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

use crate::error::CommandError;
use crate::state::AppState;
use crate::updates::{
    GithubRelease, ReleaseNotes, ReleaseRepo, UPDATE_AVAILABLE_EVENT, UPDATE_FAILED_CODE,
    UPDATE_NONE_CODE, UPDATE_NOT_CONFIGURED_CODE, UPDATE_PORTABLE_CODE, UPDATE_SIGNATURE_CODE,
    UpdateCheckResult, UpdateInfo, UpdateProgress, UpdateStatus, UpdateStore, changelog_since,
    configured_endpoint, endpoint_is_configured, repo_from_endpoint,
};
use crate::windows;

fn error(code: &str, message: impl Into<String>) -> CommandError {
    CommandError {
        code: code.to_owned(),
        message: message.into(),
        details: None,
    }
}

fn updater_error(err: tauri_plugin_updater::Error) -> CommandError {
    match err {
        tauri_plugin_updater::Error::Minisign(_) | tauri_plugin_updater::Error::Base64(_) => {
            error(UPDATE_SIGNATURE_CODE, err.to_string())
        }
        other => error(UPDATE_FAILED_CODE, other.to_string()),
    }
}

/// The release repository of this build, or `None` for unconfigured builds.
fn release_repo(app: &AppHandle) -> Option<ReleaseRepo> {
    let plugins = serde_json::to_value(&app.config().plugins).ok()?;
    repo_from_endpoint(&configured_endpoint(&plugins)?)
}

/// Whether this build has a real update source (not the placeholder).
fn updates_enabled(app: &AppHandle) -> bool {
    serde_json::to_value(&app.config().plugins)
        .ok()
        .and_then(|plugins| configured_endpoint(&plugins))
        .is_some_and(|endpoint| endpoint_is_configured(&endpoint))
}

/// Checks the release manifest for a newer version. Remembers it for
/// `update_install` and tells every window (`update://available`).
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, UpdateStore>,
) -> Result<UpdateCheckResult, CommandError> {
    let current_version = app.package_info().version.to_string();
    if !updates_enabled(&app) {
        return Ok(UpdateCheckResult {
            status: UpdateStatus::NotConfigured,
            current_version,
            update: None,
        });
    }
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(updater_error)?;
    let found = updater.check().await.map_err(updater_error)?;
    let Some(update) = found else {
        store.set(None);
        return Ok(UpdateCheckResult {
            status: UpdateStatus::UpToDate,
            current_version,
            update: None,
        });
    };
    let info = UpdateInfo {
        version: update.version.clone(),
        current_version: current_version.clone(),
        notes: update.body.clone().unwrap_or_default(),
        date: update.date.and_then(|date| {
            date.format(&time::format_description::well_known::Rfc3339)
                .ok()
        }),
        portable: state.paths.portable,
    };
    log::info!("update available: {} → {}", current_version, info.version);
    store.set(Some(update));
    let _ = app.emit(UPDATE_AVAILABLE_EVENT, &info);
    Ok(UpdateCheckResult {
        status: UpdateStatus::Available,
        current_version,
        update: Some(info),
    })
}

/// Downloads the pending update, verifies its signature, installs it and
/// restarts LWH. The frontend saves unsaved work before calling this.
/// Portable builds refuse (they update by replacing the ZIP).
#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    state: State<'_, AppState>,
    store: State<'_, UpdateStore>,
    on_progress: Channel<UpdateProgress>,
) -> Result<(), CommandError> {
    if state.paths.portable {
        return Err(error(
            UPDATE_PORTABLE_CODE,
            "portable builds update by downloading the new ZIP",
        ));
    }
    let update = store
        .get()
        .ok_or_else(|| error(UPDATE_NONE_CODE, "no pending update; check first"))?;
    let mut downloaded = 0_f64;
    let bytes = update
        .download(
            |chunk, total| {
                downloaded += chunk as f64;
                let _ = on_progress.send(UpdateProgress::Download {
                    downloaded,
                    total: total.map(|t| t as f64),
                });
            },
            || {},
        )
        .await
        .map_err(updater_error)?;
    let _ = on_progress.send(UpdateProgress::Installing);
    log::info!("installing update {}", update.version);
    // The installer replaces the running app: never block the exit with the
    // unsaved-changes prompt (the frontend saved before) and keep the
    // window geometry.
    state.allow_exit.store(true, Ordering::Relaxed);
    windows::save_main_window_state(&app);
    if let Err(err) = update.install(bytes) {
        state.allow_exit.store(false, Ordering::Relaxed);
        return Err(updater_error(err));
    }
    app.restart();
}

/// Opens the download of the pending update in the browser: the portable ZIP
/// on Windows, otherwise the release page. Only URLs derived from the
/// configured repository are opened.
#[tauri::command]
pub fn update_open_download(
    app: AppHandle,
    store: State<'_, UpdateStore>,
) -> Result<(), CommandError> {
    let repo = release_repo(&app)
        .ok_or_else(|| error(UPDATE_NOT_CONFIGURED_CODE, "no release repository"))?;
    let update = store
        .get()
        .ok_or_else(|| error(UPDATE_NONE_CODE, "no pending update; check first"))?;
    let url = if cfg!(windows) {
        repo.portable_zip(&update.version)
    } else {
        repo.release_page(&update.version)
    };
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|err| CommandError::internal(err.to_string()))
}

/// Release notes of every published version newer than `since` (newest
/// first), fetched from the GitHub Releases API.
#[tauri::command]
pub async fn releases_changelog(
    app: AppHandle,
    since: String,
) -> Result<Vec<ReleaseNotes>, CommandError> {
    let repo = release_repo(&app)
        .ok_or_else(|| error(UPDATE_NOT_CONFIGURED_CODE, "no release repository"))?;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .user_agent(concat!("LWH/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|err| error(UPDATE_FAILED_CODE, err.to_string()))?;
    let response = client
        .get(repo.api_releases())
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|err| error(UPDATE_FAILED_CODE, err.to_string()))?;
    if !response.status().is_success() {
        return Err(error(
            UPDATE_FAILED_CODE,
            format!("release list answered {}", response.status()),
        ));
    }
    let releases: Vec<GithubRelease> = response
        .json()
        .await
        .map_err(|err| error(UPDATE_FAILED_CODE, err.to_string()))?;
    Ok(changelog_since(&releases, &since))
}

/// Registers the update store; called from `setup`.
pub fn manage<R: tauri::Runtime>(app: &AppHandle<R>) {
    app.manage(UpdateStore::default());
}
