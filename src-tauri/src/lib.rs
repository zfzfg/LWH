//! Tauri application shell of LWH.
//!
//! Domain logic lives in `lwh-core` (plan D03); this crate wires it to IPC
//! commands, windows and plugins.

pub mod commands;
pub mod error;
pub mod ipc;
pub mod storage;

/// Starts the desktop application. Blocks until the app exits.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = ipc::specta_builder();

    let result = tauri::Builder::default()
        .invoke_handler(builder.invoke_handler())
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
