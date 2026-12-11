//! Typed IPC surface (plan D05): every command and shared type is registered here
//! so tauri-specta can generate `src/lib/backend/bindings.ts`.

use std::path::{Path, PathBuf};

use specta_typescript::Typescript;
use tauri_specta::{Builder, collect_commands};

use crate::{
    audio::DeviceChangedPayload,
    commands,
    error::CommandError,
    storage::{recent::RecentProjectEntry, recovery::RecoveryEntry, settings::Settings},
};
use lwh_core::project::Project;

/// Header written above the generated TypeScript bindings.
const BINDINGS_HEADER: &str = "// Source: src-tauri/src/ipc.rs. Regenerate with `pnpm bindings`; `cargo test` fails while this file is stale.";

/// Builds the tauri-specta builder with all commands and exported types.
pub fn specta_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .commands(collect_commands![
            commands::app::app_info,
            commands::app::app_open_folder,
            commands::app::app_quit,
            commands::app::app_confirm_quit,
            commands::app::app_take_pending_file,
            commands::app::system_appearance,
            commands::settings::settings_get,
            commands::settings::settings_update,
            commands::settings::settings_window_open,
            commands::settings::stage_window_open,
            commands::audio::audio_import,
            commands::audio::audio_import_cancel,
            commands::audio::audio_devices,
            commands::audio::audio_set_device,
            commands::audio::playback_play,
            commands::audio::playback_play_count_in,
            commands::audio::playback_pause,
            commands::audio::playback_seek,
            commands::audio::playback_set_loop,
            commands::audio::playback_set_volume,
            commands::audio::playback_subscribe,
            commands::analysis::analysis_grid,
            commands::analysis::analysis_structure,
            commands::analysis::analysis_cancel,
            commands::analysis::engine_set_grid,
            commands::analysis::engine_set_metronome,
            commands::phonetics::phonetics_analyze_lines,
            commands::phonetics::phonetics_word,
            commands::phonetics::rhymes_find,
            commands::phonetics::rhymes_analyze,
            commands::phonetics::synonyms_find,
            commands::phonetics::user_lexicon_list,
            commands::phonetics::user_lexicon_set,
            commands::phonetics::user_lexicon_remove,
            commands::project::project_save,
            commands::project::project_open,
            commands::project::project_check_audio_hash,
            commands::project::project_set_dirty,
            commands::project::project_export_package,
            commands::project::project_open_package,
            commands::project::recent_list,
            commands::project::recent_clear,
            commands::project::recent_remove,
            commands::project::recovery_save,
            commands::project::recovery_list,
            commands::project::recovery_load,
            commands::project::recovery_discard,
            commands::export::export_render_text,
            commands::export::export_write_text,
            commands::export::export_write_binary,
            commands::video_export::audio_export_prepare,
            commands::video_export::export_file_begin,
            commands::video_export::export_file_append,
            commands::video_export::export_file_finish,
            commands::video_export::export_file_abort,
            commands::ai::ai_set_key,
            commands::ai::ai_provider_statuses,
            commands::ai::ai_list_models,
            commands::ai::ai_test_connection,
            commands::ai::ai_run,
            commands::ai::ai_cancel,
            commands::recording::recording_devices,
            commands::recording::recording_set_device,
            commands::recording::recording_monitor_start,
            commands::recording::recording_monitor_stop,
            commands::recording::recording_status,
            commands::recording::recording_start,
            commands::recording::recording_stop,
            commands::recording::recording_cancel,
            commands::recording::takes_dir,
            commands::recording::takes_set_mix,
            commands::recording::take_peaks,
            commands::recording::take_delete_file,
            commands::recording::takes_move_files,
            commands::ml::ml_status,
            commands::ml::ml_model_install,
            commands::ml::ml_model_install_cancel,
            commands::ml::ml_model_remove,
            commands::updates::update_check,
            commands::updates::update_install,
            commands::updates::update_open_download,
            commands::updates::releases_changelog,
        ])
        .typ::<CommandError>()
        // Payload of the `settings://changed` event.
        .typ::<Settings>()
        // Payload of the `audio://device-changed` event.
        .typ::<DeviceChangedPayload>()
        // Payload of the `recents://changed` event and recovery list.
        .typ::<RecentProjectEntry>()
        .typ::<RecoveryEntry>()
        // Payload of the `update://available` event (S15).
        .typ::<crate::updates::UpdateInfo>()
        // Domain project model (plan D14).
        .typ::<Project>()
}

/// Location of the checked-in bindings, relative to this crate.
pub fn bindings_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/lib/backend/bindings.ts")
}

/// Writes the TypeScript bindings to `path`.
pub fn export_bindings(path: &Path) -> Result<(), String> {
    specta_builder()
        .export(Typescript::default().header(BINDINGS_HEADER), path)
        .map_err(|err| err.to_string())
}
