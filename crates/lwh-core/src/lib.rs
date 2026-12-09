//! `lwh-core` holds the pure logic of LWH (Lyrics Write Helper).
//!
//! The crate has no Tauri dependency, so everything in here can be tested and
//! benchmarked without building a webview (plan decision D03). The Tauri shell in
//! `src-tauri` only adapts these APIs to IPC commands.

#![forbid(unsafe_code)]
#![warn(missing_docs)]

pub mod analysis;
pub mod audio;
pub mod error;
pub mod export;
pub mod io;
pub mod phonetics;
pub mod project;
pub mod timing;

pub use error::{Error, ErrorCode, Result};

/// Version of `lwh-core`, taken from the workspace manifest.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
