//! Tauri application shell of LWH.
//!
//! Domain logic lives in `lwh-core` (plan D03); this crate wires it to IPC
//! commands, windows and plugins.

pub mod ai;
pub mod audio;
pub mod commands;
pub mod error;
pub mod ipc;
pub mod logging;
pub mod ml;
pub mod state;
pub mod storage;
pub mod updates;
pub mod windows;

use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::audio::AudioEngine;
use crate::state::{AnalysisStore, AppState, AudioStore, VideoExportFiles};
use crate::storage::paths::{AppPaths, OsDirs};
use crate::storage::recent::RecentStore;
use crate::storage::settings::{self, LoadOutcome, SettingsStore};

/// Event emitted when the OS or a second instance asks LWH to open a `.lwh`/`.lwhz` file.
pub const OPEN_FILE_EVENT: &str = "app://open-file";

fn is_project_file_path(arg: &str) -> bool {
    let ext = Path::new(arg)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);
    matches!(ext.as_deref(), Some("lwh" | "lwhz"))
}

fn find_project_arg<I, S>(args: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .map(|s| s.as_ref().to_owned())
        .find(|s| is_project_file_path(s) && Path::new(s).is_file())
}

fn dispatch_open_file<R: Runtime>(app: &AppHandle<R>, path: String) {
    if let Some(state) = app.try_state::<AppState>() {
        *state
            .pending_open_file
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(path);
    }
    if let Some(window) = app.get_webview_window(windows::MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit(OPEN_FILE_EVENT, ());
    }
}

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
    let recents = RecentStore::load(paths.recent_projects_file());
    load_phonetics(&paths, find_german_synonyms(app));
    let pending = find_project_arg(std::env::args());

    app.manage(AppState {
        paths,
        settings: SettingsStore::new(settings_path, settings),
        recents,
        audio: AudioStore::default(),
        video_exports: VideoExportFiles::default(),
        analysis: AnalysisStore::default(),
        engine: std::sync::Arc::new(engine),
        recorder: audio::Recorder::default(),
        ai: ai::service::AiService::new(),
        ml: ml::MlStore::default(),
        dirty: AtomicBool::new(false),
        allow_exit: AtomicBool::new(false),
        pending_open_file: Mutex::new(pending),
    });
    app.manage(windows::MainWindowBounds::default());
    app.manage(windows::StageWindowBounds::default());
    app.manage(windows::SettingsWindowBounds::default());
    commands::updates::manage(app);

    windows::create_main_window(app)?;
    Ok(())
}

/// Finds the separate German synonym data file (LGPL resource, plan S11):
/// installed builds resolve it through the bundle resources, dev builds fall
/// back to the checked-in file next to this crate.
fn find_german_synonyms<R: Runtime>(app: &AppHandle<R>) -> Option<std::path::PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(dir) = app.path().resource_dir() {
        candidates.push(dir.join("de_synonyms.tsv"));
        // Bundled as `resources/de_synonyms.tsv` (tauri.conf.json): inside
        // `Contents/Resources/` on macOS and `/usr/lib/LWH/` on Linux (S15).
        candidates.push(dir.join("resources").join("de_synonyms.tsv"));
    }
    if let Ok(exe) = std::env::current_exe()
        && let Some(dir) = exe.parent()
    {
        candidates.push(dir.join("de_synonyms.tsv"));
        candidates.push(dir.join("resources").join("de_synonyms.tsv"));
    }
    if cfg!(debug_assertions) {
        candidates.push(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("de_synonyms.tsv"),
        );
    }
    candidates.into_iter().find(|path| path.is_file())
}

/// Loads the user pronunciation dictionary and warms the lexica and rhyme
/// indexes on a background thread, so the first editor analysis and rhyme
/// search do not pay for it (plan S10).
fn load_phonetics(paths: &AppPaths, german_synonyms: Option<std::path::PathBuf>) {
    let engine = lwh_core::phonetics::engine();
    if let Err(err) = lwh_core::phonetics::load_user_lexicon(engine, &paths.user_lexicon_file()) {
        log::warn!("user lexicon unreadable, starting without it: {err}");
    }
    match german_synonyms {
        Some(path) => match lwh_core::phonetics::synonyms::load_index_file(&path) {
            Ok(index) => {
                log::debug!("German synonyms loaded ({} words)", index.len());
                engine.set_synonyms_de(index);
            }
            Err(err) => log::warn!("German synonyms unreadable, continuing without: {err}"),
        },
        None => log::warn!("German synonym resource not found, continuing without it"),
    }
    let spawned = std::thread::Builder::new()
        .name("phonetics-warmup".into())
        .spawn(|| {
            let start = std::time::Instant::now();
            lwh_core::phonetics::engine().warm_up();
            log::debug!("phonetics lexica ready in {:?}", start.elapsed());
        });
    if let Err(err) = spawned {
        log::warn!("could not start phonetics warm-up: {err}");
    }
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
        if invoke.message.command() == "audio_peaks"
            || invoke.message.command() == "audio_export_chunk"
        {
            dispatch_invoke(
                tauri::generate_handler![
                    commands::audio::audio_peaks,
                    commands::video_export::audio_export_chunk
                ],
                invoke,
            )
        } else {
            specta_handler(invoke)
        }
    };

    let built = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(path) = find_project_arg(&args) {
                dispatch_open_file(app, path);
            } else if let Some(window) = app.get_webview_window(windows::MAIN) {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(invoke_handler)
        .setup(|app| setup(app.handle()))
        .on_window_event(windows::on_window_event)
        .build(tauri::generate_context!());

    match built {
        Ok(app) => {
            app.run(|app, event| match event {
                tauri::RunEvent::ExitRequested { api, .. } => {
                    if let Some(state) = app.try_state::<AppState>()
                        && state.dirty.load(Ordering::Relaxed)
                        && !state.allow_exit.load(Ordering::Relaxed)
                    {
                        api.prevent_exit();
                        windows::request_main_close_prompt(app);
                    }
                }
                #[cfg(any(target_os = "macos", target_os = "ios"))]
                tauri::RunEvent::Opened { urls } => {
                    if let Some(path) = urls
                        .into_iter()
                        .filter_map(|url| url.to_file_path().ok())
                        .find(|p| {
                            p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                                e.eq_ignore_ascii_case("lwh") || e.eq_ignore_ascii_case("lwhz")
                            })
                        })
                    {
                        dispatch_open_file(app, path.display().to_string());
                    }
                }
                _ => {}
            });
        }
        Err(err) => {
            // Binary boundary: nothing left to recover, report and exit non-zero.
            #[allow(clippy::print_stderr)]
            {
                eprintln!("LWH failed to start: {err}");
            }
            std::process::exit(1);
        }
    }
}
