//! Error payload sent to the frontend: `{ code, message, details? }` (plan §2.4).

use serde::Serialize;
use specta::Type;

/// Serializable command error. The frontend translates `code` (`errors.<code>`);
/// `message` is an English fallback for logs, `details` optional diagnostics.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    /// Stable machine-readable code, see [`lwh_core::ErrorCode`].
    pub code: String,
    /// Human-readable English description (never shown untranslated in the UI).
    pub message: String,
    /// Optional technical details for diagnostics.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
}

/// Code for failures inside the app shell that have no domain meaning
/// (window creation, plugin errors). Translated as a generic error.
pub const INTERNAL_CODE: &str = "internal";

impl CommandError {
    /// An internal error with an English `message` for the log.
    pub fn internal(message: impl Into<String>) -> Self {
        Self {
            code: INTERNAL_CODE.to_owned(),
            message: message.into(),
            details: None,
        }
    }
}

impl From<lwh_core::Error> for CommandError {
    fn from(err: lwh_core::Error) -> Self {
        Self {
            code: err.code().as_str().to_owned(),
            message: err.to_string(),
            details: std::error::Error::source(&err).map(|source| source.to_string()),
        }
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for CommandError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_error_maps_to_code_message_and_details() {
        let core = lwh_core::Error::io(
            "song.lwh",
            std::io::Error::new(std::io::ErrorKind::PermissionDenied, "denied"),
        );
        let err = CommandError::from(core);
        assert_eq!(err.code, "io");
        assert!(err.message.contains("song.lwh"));
        assert_eq!(err.details.as_deref(), Some("denied"));
    }

    #[test]
    fn internal_error_has_stable_code() {
        let err = CommandError::internal("window failed");
        assert_eq!(err.code, "internal");
        assert_eq!(err.to_string(), "internal: window failed");
    }

    #[test]
    fn serializes_camel_case_and_omits_missing_details() {
        let err = CommandError::from(lwh_core::Error::InvalidArgument("x".into()));
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "invalidArgument");
        assert!(json.get("details").is_none());
    }
}
