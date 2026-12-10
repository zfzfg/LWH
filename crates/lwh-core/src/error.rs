//! Error type shared by all `lwh-core` modules.
//!
//! Every error carries a stable [`ErrorCode`]. The frontend translates errors by
//! that code (`errors.<code>`), never by the English message, so codes must not be
//! renamed once released.

use std::path::PathBuf;

/// Convenience alias for results in `lwh-core`.
pub type Result<T, E = Error> = std::result::Result<T, E>;

/// Errors produced by `lwh-core`.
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
    /// A requested file does not exist.
    #[error("file not found: {0}")]
    NotFound(PathBuf),
    /// The file format or codec is not supported.
    #[error("unsupported audio format: {0}")]
    UnsupportedFormat(String),
    /// The file is damaged or contains no playable audio.
    #[error("corrupt audio file: {0}")]
    CorruptFile(String),
    /// The audio is playable but silent – no onsets to analyse (S16).
    #[error("silent audio file: {0}")]
    SilentAudio(String),
    /// The audio track exceeds the maximum supported duration.
    #[error("audio exceeds maximum duration ({duration_sec}s > {max_sec}s)")]
    TooLong {
        /// Detected or decoded duration in seconds.
        duration_sec: u64,
        /// Maximum supported duration in seconds.
        max_sec: u64,
    },
    /// An ongoing operation was cancelled by the user.
    #[error("operation cancelled")]
    Cancelled,
    /// An audio output device error occurred.
    #[error("audio device error: {0}")]
    AudioDevice(String),
    /// Microphone (input) access was denied by the OS or the user (plan S13).
    #[error("microphone access denied: {0}")]
    MicrophoneDenied(String),
    /// No audio input device is available for recording (plan S13).
    #[error("no audio input device: {0}")]
    NoInputDevice(String),
    /// A project file is malformed, has the wrong format or fails validation.
    #[error("invalid project: {0}")]
    InvalidProject(String),
    /// A project file requires a newer version of LWH.
    #[error("unsupported project schema version {found} (max supported {max_supported})")]
    UnsupportedProjectVersion {
        /// Schema version found in the file.
        found: u32,
        /// Highest schema version supported by this build.
        max_supported: u32,
    },
    /// The optional ML model could not be loaded or run (plan S14).
    #[error("ml inference failed: {0}")]
    Inference(String),
}

impl Error {
    /// Stable machine-readable code of this error.
    pub fn code(&self) -> ErrorCode {
        match self {
            Self::Io { .. } => ErrorCode::Io,
            Self::InvalidArgument(_) => ErrorCode::InvalidArgument,
            Self::NotFound(_) => ErrorCode::NotFound,
            Self::UnsupportedFormat(_) => ErrorCode::UnsupportedFormat,
            Self::CorruptFile(_) => ErrorCode::CorruptFile,
            Self::SilentAudio(_) => ErrorCode::SilentAudio,
            Self::TooLong { .. } => ErrorCode::TooLong,
            Self::Cancelled => ErrorCode::Cancelled,
            Self::AudioDevice(_) => ErrorCode::AudioDevice,
            Self::MicrophoneDenied(_) => ErrorCode::MicrophoneDenied,
            Self::NoInputDevice(_) => ErrorCode::NoInputDevice,
            Self::InvalidProject(_) => ErrorCode::InvalidProject,
            Self::UnsupportedProjectVersion { .. } => ErrorCode::UnsupportedProjectVersion,
            Self::Inference(_) => ErrorCode::MlInference,
        }
    }

    /// Wraps an [`std::io::Error`] together with the path it concerns, mapping
    /// `NotFound` to [`Error::NotFound`].
    pub fn io(path: impl Into<PathBuf>, source: std::io::Error) -> Self {
        let path = path.into();
        if source.kind() == std::io::ErrorKind::NotFound {
            return Self::NotFound(path);
        }
        Self::Io { path, source }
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
    /// See [`Error::NotFound`].
    NotFound,
    /// See [`Error::UnsupportedFormat`].
    UnsupportedFormat,
    /// See [`Error::CorruptFile`].
    CorruptFile,
    /// See [`Error::SilentAudio`].
    SilentAudio,
    /// See [`Error::TooLong`].
    TooLong,
    /// See [`Error::Cancelled`].
    Cancelled,
    /// See [`Error::AudioDevice`].
    AudioDevice,
    /// See [`Error::MicrophoneDenied`].
    MicrophoneDenied,
    /// See [`Error::NoInputDevice`].
    NoInputDevice,
    /// See [`Error::InvalidProject`].
    InvalidProject,
    /// See [`Error::UnsupportedProjectVersion`].
    UnsupportedProjectVersion,
    /// See [`Error::Inference`].
    MlInference,
}

impl ErrorCode {
    /// The code as used in IPC payloads and i18n keys (`errors.<code>`).
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Io => "io",
            Self::InvalidArgument => "invalidArgument",
            Self::NotFound => "notFound",
            Self::UnsupportedFormat => "unsupportedFormat",
            Self::CorruptFile => "corruptFile",
            Self::SilentAudio => "silentAudio",
            Self::TooLong => "tooLong",
            Self::Cancelled => "cancelled",
            Self::AudioDevice => "audioDevice",
            Self::MicrophoneDenied => "microphoneDenied",
            Self::NoInputDevice => "noInputDevice",
            Self::InvalidProject => "invalidProject",
            Self::UnsupportedProjectVersion => "unsupportedProjectVersion",
            Self::MlInference => "mlInference",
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
            std::io::Error::new(std::io::ErrorKind::PermissionDenied, "denied"),
        );
        assert_eq!(err.code(), ErrorCode::Io);
        assert_eq!(err.code().as_str(), "io");
        let message = err.to_string();
        assert!(message.contains("demo.wav"), "{message}");
        assert!(std::error::Error::source(&err).is_some());
    }

    #[test]
    fn io_not_found_maps_to_not_found_code() {
        let err = Error::io(
            "beats/missing.wav",
            std::io::Error::new(std::io::ErrorKind::NotFound, "missing"),
        );
        assert_eq!(err.code(), ErrorCode::NotFound);
        assert_eq!(err.code().as_str(), "notFound");
    }

    #[test]
    fn invalid_argument_code_is_camel_case() {
        let err = Error::InvalidArgument("bpm must be positive".into());
        assert_eq!(err.code().to_string(), "invalidArgument");
        assert_eq!(err.to_string(), "invalid argument: bpm must be positive");
    }
}
