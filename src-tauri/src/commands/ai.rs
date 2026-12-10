//! AI assistant commands (plan S12, D16): provider config comes from the
//! settings, keys from the keyring/file store – the webview never sees key
//! material, only "has key: yes/no".

use tauri::State;
use tauri::ipc::Channel;

use crate::ai::keys::{KeyStore, resolve_key_store};
use crate::ai::runner::{run_task, test_connection};
use crate::ai::service::AiError;
use crate::ai::{AiProviderConfig, AiProviderStatus, AiRunRequest, AiSuggestion, AiTestResult};
use crate::error::CommandError;
use crate::state::AppState;

/// Longest accepted API key (real keys are far shorter).
const MAX_KEY_CHARS: usize = 1024;
/// Longest accepted request id (frontend-generated UUIDs are 36).
const MAX_REQUEST_ID_CHARS: usize = 128;

fn invalid(message: String) -> CommandError {
    CommandError::from(lwh_core::Error::InvalidArgument(message))
}

fn ai_error(err: AiError) -> CommandError {
    CommandError {
        code: err.code().to_owned(),
        message: err.to_string(),
        details: None,
    }
}

fn key_store(state: &AppState) -> impl KeyStore {
    let settings = state.settings.get();
    resolve_key_store(settings.ai_portable_keys, &state.paths.ai_keys_file())
}

/// Looks up the configured provider in `settings`. `require_enabled` gates
/// the actual AI calls; key management also works while AI is off.
fn lookup_provider(
    settings: &crate::storage::settings::Settings,
    provider_id: &str,
    require_enabled: bool,
) -> Result<AiProviderConfig, CommandError> {
    if require_enabled && !settings.ai_enabled {
        return Err(ai_error(AiError::NotConfigured(
            "the AI assistant is switched off".into(),
        )));
    }
    settings
        .ai_providers
        .iter()
        .find(|provider| provider.id == provider_id)
        .cloned()
        .ok_or_else(|| {
            ai_error(AiError::NotConfigured(format!(
                "unknown provider “{provider_id}”"
            )))
        })
}

/// Looks up the configured provider and its key.
fn provider_and_key(
    state: &AppState,
    provider_id: &str,
    require_enabled: bool,
) -> Result<(AiProviderConfig, Option<String>), CommandError> {
    let settings = state.settings.get();
    let provider = lookup_provider(&settings, provider_id, require_enabled)?;
    let key = key_store(state).get(provider_id);
    Ok((provider, key))
}

/// Stores (or, for `None`/empty, removes) the API key of a provider.
/// Returns whether a key is set afterwards.
#[tauri::command]
pub fn ai_set_key(
    state: State<'_, AppState>,
    provider_id: String,
    key: Option<String>,
) -> Result<bool, CommandError> {
    // The provider must exist so typos cannot orphan keys in the keyring.
    provider_and_key(&state, &provider_id, false)?;
    let store = key_store(&state);
    let trimmed = key.as_deref().map(str::trim).unwrap_or_default();
    if trimmed.is_empty() {
        store
            .delete(&provider_id)
            .map_err(|err| invalid(format!("could not remove the key: {err}")))?;
        return Ok(false);
    }
    if trimmed.chars().count() > MAX_KEY_CHARS {
        return Err(invalid("API key is too long".into()));
    }
    store
        .set(&provider_id, trimmed)
        .map_err(|err| invalid(format!("could not save the key: {err}")))?;
    Ok(true)
}

/// Key presence of every configured provider (never the key material).
#[tauri::command]
pub fn ai_provider_statuses(state: State<'_, AppState>) -> Vec<AiProviderStatus> {
    let settings = state.settings.get();
    let store = key_store(&state);
    settings
        .ai_providers
        .iter()
        .map(|provider| AiProviderStatus {
            has_key: store.get(&provider.id).is_some(),
            id: provider.id.clone(),
        })
        .collect()
}

/// Fetches the provider's current model ids.
#[tauri::command]
pub async fn ai_list_models(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<Vec<String>, CommandError> {
    let (provider, key) = provider_and_key(&state, &provider_id, true)?;
    let token = state.ai.begin(&format!("models:{provider_id}"));
    let result = state
        .ai
        .list_models(&provider, key.as_deref(), &token)
        .await;
    state.ai.finish(&format!("models:{provider_id}"), &token);
    result.map_err(ai_error)
}

/// Checks a provider (“Verbindung testen”, plan S12/S14d): model list when
/// the provider exposes one, otherwise a minimal chat ping.
#[tauri::command]
pub async fn ai_test_connection(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<AiTestResult, CommandError> {
    let (provider, key) = provider_and_key(&state, &provider_id, true)?;
    let token = state.ai.begin(&format!("test:{provider_id}"));
    let outcome = test_connection(&state.ai, &provider, key.as_deref(), &token).await;
    state.ai.finish(&format!("test:{provider_id}"), &token);
    let outcome = outcome.map_err(ai_error)?;
    Ok(AiTestResult {
        provider_id,
        model_count: outcome.model_count,
        model_list_available: outcome.model_list_available,
        configured_model_listed: outcome.configured_model_listed,
    })
}

/// Runs one AI task: streams reply text deltas over `channel` and returns the
/// locally checked, fit-sorted suggestions.
#[tauri::command]
pub async fn ai_run(
    state: State<'_, AppState>,
    request: AiRunRequest,
    channel: Channel<String>,
) -> Result<Vec<AiSuggestion>, CommandError> {
    if request.request_id.trim().is_empty()
        || request.request_id.chars().count() > MAX_REQUEST_ID_CHARS
    {
        return Err(invalid("invalid request id".into()));
    }
    let (provider, key) = provider_and_key(&state, &request.provider_id, true)?;

    let token = state.ai.begin(&request.request_id);
    let stream_channel = channel.clone();
    let mut on_delta = |delta: &str| {
        let _ = stream_channel.send(delta.to_owned());
    };
    let result = run_task(
        &state.ai,
        &provider,
        key.as_deref(),
        &request,
        &token,
        &mut on_delta,
    )
    .await;
    state.ai.finish(&request.request_id, &token);

    Ok(result.map_err(ai_error)?.suggestions)
}

/// Cancels the run under `request_id`, if any.
#[tauri::command]
pub fn ai_cancel(state: State<'_, AppState>, request_id: String) {
    state.ai.cancel(&request_id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::AiProviderKind;
    use crate::ai::keys::FileKeyStore;
    use crate::storage::settings::{Settings, SettingsPatch};

    fn test_settings(ai_enabled: bool) -> Settings {
        let provider = AiProviderConfig {
            id: "p1".into(),
            kind: AiProviderKind::OpenAiCompatible,
            name: "Local".into(),
            base_url: "http://localhost:11434/v1".into(),
            model: "llama".into(),
            temperature: 0.7,
        };
        Settings {
            ai_enabled,
            ai_providers: vec![provider],
            ai_portable_keys: true,
            ..Settings::default()
        }
        .normalized()
    }

    #[test]
    fn key_management_uses_the_file_store_in_portable_opt_in() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ai-keys.json");
        let store = resolve_key_store(true, &path);
        // The composite's primary is the file store here (portable opt-in):
        // a direct file read must see the same value.
        assert_eq!(store.get("p1"), None);
        store.set("p1", "test-key-value").unwrap();
        assert_eq!(
            FileKeyStore::new(&path).get("p1").as_deref(),
            Some("test-key-value")
        );
        store.delete("p1").unwrap();
        assert_eq!(store.get("p1"), None);
    }

    #[test]
    fn unknown_provider_and_disabled_ai_are_rejected() {
        let settings = test_settings(false);
        let err = lookup_provider(&settings, "nope", false).unwrap_err();
        assert_eq!(err.code, "aiNotConfigured");
        let err = lookup_provider(&settings, "p1", true).unwrap_err();
        assert_eq!(err.code, "aiNotConfigured");
        assert!(err.message.contains("switched off"), "{err}");
        assert!(lookup_provider(&settings, "p1", false).is_ok());
    }

    #[test]
    fn settings_patch_keeps_providers_and_default() {
        let settings = Settings::default();
        let provider = AiProviderConfig {
            id: "p9".into(),
            kind: AiProviderKind::Gemini,
            name: "Gemini".into(),
            base_url: String::new(),
            model: "gemini-x".into(),
            temperature: 9.0,
        };
        let next = settings.apply(SettingsPatch {
            ai_providers: Some(vec![provider]),
            ai_enabled: Some(true),
            ..SettingsPatch::default()
        });
        assert!(next.ai_enabled);
        assert_eq!(next.ai_providers.len(), 1);
        assert_eq!(next.ai_providers[0].temperature, 2.0);
        assert_eq!(next.ai_default_provider_id.as_deref(), Some("p9"));
    }
}
