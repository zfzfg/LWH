//! Tauri application shell of LWH.
//!
//! Domain logic lives in `lwh-core` (plan D03); this crate wires it to IPC
//! commands, windows and plugins.

pub mod audio;
pub mod commands;
pub mod error;
pub mod ipc;
pub mod logging;
pub mod state;
pub mod storage;
pub mod windows;

use tauri::{AppHandle, Manager, Runtime};

use crate::audio::AudioEngine;
use crate::state::{AnalysisStore, AppState, AudioStore};
use crate::storage::paths::{AppPaths, OsDirs};
use crate::storage::settings::{self, LoadOutcome, SettingsStore};

/// Resolves the storage locations for the running executable.
fn resolve_paths<R: Runtime>(app: &AppHandle<R>) -> AppPaths {
    let resolver = app.path();
    // The resolver only fails without a home directory; fall back to temp so
    // the app still starts (and says where it writes in the log).
    let fallback = std::env::temp_dir().join("LWH");
    let os = OsDirs {
        config: resolver
            .app_config_dir()
            .unwrap_or_else(|_| fallback.join("config")),
        data: resolver
            .app_data_dir()
            .unwrap_or_else(|_| fallback.join("data")),
        cache: resolver
            .app_cache_dir()
            .unwrap_or_else(|_| fallback.join("cache")),
        logs: resolver
            .app_log_dir()
            .unwrap_or_else(|_| fallback.join("logs")),
    };
    let exe = std::env::current_exe().unwrap_or_default();
    AppPaths::resolve(&exe, os)
}

fn setup<R: Runtime>(app: &AppHandle<R>) -> Result<(), Box<dyn std::error::Error>> {
    let paths = resolve_paths(app);
    let failures = paths.ensure_dirs();
    logging::init(app, &paths)?;
    log::info!(
        "LWH {} starting ({} mode, config at {})",
        app.package_info().version,
        if paths.portable {
            "portable"
        } else {
            "installed"
        },
        paths.config.display()
    );
    for (dir, err) in failures {
        log::error!("could not create {}: {err}", dir.display());
    }

    let settings_path = paths.settings_file();
    let outcome = settings::load(&settings_path);
    match &outcome {
        LoadOutcome::Loaded(_) => log::debug!("settings loaded"),
        LoadOutcome::Missing(_) => log::info!("no settings yet, using defaults"),
        LoadOutcome::Recovered { backup, reason, .. } => log::warn!(
            "settings unreadable ({reason}); using defaults, old file kept at {backup:?}"
        ),
    }
    let settings = outcome.settings().clone();
    let engine = AudioEngine::start(app.clone(), settings.audio_output_device.clone());
    if let Err(err) = engine.set_volume(settings.audio_volume as f32 / 100.0) {
        log::warn!("could not apply saved audio volume at startup: {err}");
    }
    app.manage(AppState {
        paths,
        settings: SettingsStore::new(settings_path, settings),
        audio: AudioStore::default(),
        analysis: AnalysisStore::default(),
        engine,
    });
    app.manage(windows::MainWindowBounds::default());

    windows::create_main_window(app)?;
    Ok(())
}

fn dispatch_invoke(
    handler: impl FnOnce(tauri::ipc::Invoke<tauri::Wry>) -> bool,
    invoke: tauri::ipc::Invoke<tauri::Wry>,
) -> bool {
    handler(invoke)
}

/// Starts the desktop application. Blocks until the app exits.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = ipc::specta_builder();
    let specta_handler = builder.invoke_handler();
    let invoke_handler = move |invoke: tauri::ipc::Invoke<tauri::Wry>| -> bool {
        if invoke.message.command() == "audio_peaks" {
            dispatch_invoke(
                tauri::generate_handler![commands::audio::audio_peaks],
                invoke,
            )
        } else {
            specta_handler(invoke)
        }
    };

    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(invoke_handler)
        .setup(|app| setup(app.handle()))
        .on_window_event(windows::on_window_event)
        .run(tauri::generate_context!());

    if let Err(err) = result {
        // Binary boundary: nothing left to recover, report and exit non-zero.
        #[allow(clippy::print_stderr)]
        {
            eprintln!("LWH failed to start: {err}");
        }
        std::process::exit(1);
    }
}
