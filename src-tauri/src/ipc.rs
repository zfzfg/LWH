//! Typed IPC surface (plan D05): every command and shared type is registered here
//! so tauri-specta can generate `src/lib/backend/bindings.ts`.

use std::path::{Path, PathBuf};

use specta_typescript::Typescript;
use tauri_specta::{Builder, collect_commands};

use crate::{
    audio::DeviceChangedPayload, commands, error::CommandError, storage::settings::Settings,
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
        ])
        .typ::<CommandError>()
        // Payload of the `settings://changed` event.
        .typ::<Settings>()
        // Payload of the `audio://device-changed` event.
        .typ::<DeviceChangedPayload>()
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
