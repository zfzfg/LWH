//! Error type shared by all `lwh-core` modules.
//!
//! Every error carries a stable [`ErrorCode`]. The frontend translates errors by
//! that code (`errors.<code>`), never by the English message, so codes must not be
//! renamed once released.

use std::path::PathBuf;

/// Convenience alias for results in `lwh-core`.
pub type Result<T, E = Error> = std::result::Result<T, E>;

/// Errors produced by `lwh-core`.
///
/// Later steps add variants for their domains (decoding, analysis, project files…).
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// Reading or writing a file failed.
    #[error("I/O error at {path}: {source}")]
    Io {
        /// The file or directory involved.
        path: PathBuf,
        /// The underlying OS error.
        #[source]
        source: std::io::Error,
    },
    /// An argument was outside its valid range.
    #[error("invalid argument: {0}")]
    InvalidArgument(String),
}

impl Error {
    /// Stable machine-readable code of this error.
    pub fn code(&self) -> ErrorCode {
        match self {
            Self::Io { .. } => ErrorCode::Io,
            Self::InvalidArgument(_) => ErrorCode::InvalidArgument,
        }
    }

    /// Wraps an [`std::io::Error`] together with the path it concerns.
    pub fn io(path: impl Into<PathBuf>, source: std::io::Error) -> Self {
        Self::Io {
            path: path.into(),
            source,
        }
    }
}

/// Stable error codes, serialized as `camelCase` strings for the frontend.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[non_exhaustive]
pub enum ErrorCode {
    /// See [`Error::Io`].
    Io,
    /// See [`Error::InvalidArgument`].
    InvalidArgument,
}

impl ErrorCode {
    /// The code as used in IPC payloads and i18n keys (`errors.<code>`).
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Io => "io",
            Self::InvalidArgument => "invalidArgument",
        }
    }
}

impl std::fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn io_error_has_code_and_mentions_path() {
        let err = Error::io(
            "beats/demo.wav",
            std::io::Error::new(std::io::ErrorKind::NotFound, "missing"),
        );
        assert_eq!(err.code(), ErrorCode::Io);
        assert_eq!(err.code().as_str(), "io");
        let message = err.to_string();
        assert!(message.contains("demo.wav"), "{message}");
        assert!(std::error::Error::source(&err).is_some());
    }

    #[test]
    fn invalid_argument_code_is_camel_case() {
        let err = Error::InvalidArgument("bpm must be positive".into());
        assert_eq!(err.code().to_string(), "invalidArgument");
        assert_eq!(err.to_string(), "invalid argument: bpm must be positive");
    }
}
