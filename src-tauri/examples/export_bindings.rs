//! Regenerates `src/lib/backend/bindings.ts` (`pnpm bindings`) without starting the GUI.

fn main() {
    let path = lwh_lib::ipc::bindings_path();
    if let Err(err) = lwh_lib::ipc::export_bindings(&path) {
        #[allow(clippy::print_stderr)]
        {
            eprintln!("failed to export bindings to {}: {err}", path.display());
        }
        std::process::exit(1);
    }
    #[allow(clippy::print_stdout)]
    {
        println!("bindings written to {}", path.display());
    }
}
