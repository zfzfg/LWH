//! Typed IPC surface (plan D05): every command and shared type is registered here
//! so tauri-specta can generate `src/lib/backend/bindings.ts`.

use std::path::{Path, PathBuf};

use specta_typescript::Typescript;
use tauri_specta::{Builder, collect_commands};

use crate::{commands, error::CommandError, storage::settings::Settings};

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
        ])
        .typ::<CommandError>()
        // Payload of the `settings://changed` event.
        .typ::<Settings>()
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
