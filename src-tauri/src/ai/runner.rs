//! Shared AI execution logic (plan S14d): the Tauri commands and the live
//! harness run exactly the same code path – model/temperature/count
//! resolution, prompt building, streaming, extraction and the local
//! phonetic check. `commands::ai` is a thin wrapper around this module.

use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use super::check::enrich_suggestions;
use super::craft::analyze;
use super::parse::{ExtractionPath, extract_suggestions_report};
use super::profiles::profile_for;
use super::prompts::{DEFAULT_COUNT, MAX_COUNT, build_messages};
use super::service::{AiError, AiService, ChatCall, DEFAULT_IDLE_TIMEOUT};
use super::{AiProviderConfig, AiRunRequest, AiSuggestion, TEMPERATURE_RANGE};

/// Outcome of one `run_task` execution (app and harness share it).
pub struct RunOutcome {
    /// Locally checked, fit-sorted suggestions.
    pub suggestions: Vec<AiSuggestion>,
    /// Raw accumulated reply text (harness report diagnostics).
    pub reply_text: String,
    /// Extraction stage that produced the suggestions.
    pub extraction: ExtractionPath,
}

/// Outcome of a connection test (S14d): the model list may be unavailable,
/// in which case a minimal chat ping proved reachability instead.
#[derive(Debug, Clone, PartialEq)]
pub struct TestConnectionOutcome {
    /// Number of models the provider reported (0 when the list is missing).
    pub model_count: u32,
    /// Whether the provider exposed a model list at all.
    pub model_list_available: bool,
    /// Whether the configured model appears in the list.
    pub configured_model_listed: Option<bool>,
}

/// Resolves the effective model id (request override, else provider config).
pub fn resolve_model(config: &AiProviderConfig, request: &AiRunRequest) -> String {
    request
        .model
        .as_deref()
        .map(str::trim)
        .filter(|model| !model.is_empty())
        .unwrap_or(config.model.trim())
        .to_owned()
}

/// Output-token budget for `count` suggestions (plus reasoning headroom:
/// reasoning tokens count against the same limit at GLM/OpenAI/Muse, live
/// S14d and S16 – the base was raised in S16 after Muse hit `finish:
/// length` with reasoning-only replies at the old budget).
pub fn output_limit_for(count: u32) -> u32 {
    2048u32.saturating_add(count.saturating_mul(512)).min(8192)
}

/// Builds the service call for one task (profile-aware temperature).
fn chat_call<'a>(
    config: &'a AiProviderConfig,
    api_key: Option<&'a str>,
    model: &'a str,
    system: &'a str,
    user: &'a str,
    requested_temperature: f64,
    output_limit: u32,
) -> ChatCall<'a> {
    let profile = profile_for(config, model);
    let mut call = ChatCall::new(
        config,
        api_key,
        model,
        system,
        user,
        profile.resolved_temperature(requested_temperature),
    );
    call.output_limit = output_limit;
    call.idle_timeout = DEFAULT_IDLE_TIMEOUT;
    call
}

/// Runs one AI task end to end (prompt → stream → extract → local check).
pub async fn run_task(
    service: &AiService,
    config: &AiProviderConfig,
    api_key: Option<&str>,
    request: &AiRunRequest,
    token: &Arc<AtomicBool>,
    on_delta: &mut (dyn FnMut(&str) + Send),
) -> Result<RunOutcome, AiError> {
    let model = resolve_model(config, request);
    let requested_temperature = request
        .temperature
        .filter(|temp| temp.is_finite())
        .unwrap_or(config.temperature)
        .clamp(TEMPERATURE_RANGE.0, TEMPERATURE_RANGE.1);
    let count = request.count.unwrap_or(DEFAULT_COUNT).clamp(1, MAX_COUNT);
    let (system, user) = build_messages(request);
    let call = chat_call(
        config,
        api_key,
        &model,
        &system,
        &user,
        requested_temperature,
        output_limit_for(count),
    );
    // One bounded retry for the provider flakiness observed live (S14d/S16):
    // a stream that ends without any text (empty reply, including the
    // reasoning-only `finish: length` shape) is retried exactly once with a
    // doubled output budget (capped) – reasoning may have eaten the first
    // limit (Muse live runs, S16). Genuine errors are not retried.
    let reply = match service.stream_chat(&call, token, on_delta).await {
        Ok(reply) => reply,
        Err(AiError::BadResponse(message)) if message.contains("empty reply") => {
            let retry_limit = call.output_limit.saturating_mul(2).min(8192);
            if retry_limit > call.output_limit {
                let retry = chat_call(
                    config,
                    api_key,
                    &model,
                    &system,
                    &user,
                    requested_temperature,
                    retry_limit,
                );
                service.stream_chat(&retry, token, on_delta).await?
            } else {
                service.stream_chat(&call, token, on_delta).await?
            }
        }
        Err(err) => return Err(err),
    };
    let (texts, extraction) = extract_suggestions_report(&reply, count as usize);
    if texts.is_empty() {
        return Err(AiError::BadResponse(
            "no suggestions in the provider reply".into(),
        ));
    }
    // Same context analysis the prompt used (S15): flexible target and the
    // scheme's rhyme partner instead of an exact count and the previous line.
    let craft = analyze(request);
    let suggestions = enrich_suggestions(
        request.language,
        texts,
        craft.target.map(|target| target.value),
        craft.target.map_or(0, |target| target.tolerance),
        craft.rhyme_target(request),
    );
    Ok(RunOutcome {
        suggestions,
        reply_text: reply,
        extraction,
    })
}

/// Tests a provider: model list when available, otherwise a minimal chat
/// ping (S14d). Auth/transport failures from the list call are surfaced
/// unchanged instead of being masked by a ping.
pub async fn test_connection(
    service: &AiService,
    config: &AiProviderConfig,
    api_key: Option<&str>,
    token: &Arc<AtomicBool>,
) -> Result<TestConnectionOutcome, AiError> {
    match service.list_models(config, api_key, token).await {
        Ok(models) => {
            let configured = config.model.trim();
            let listed = if configured.is_empty() {
                None
            } else {
                Some(models.iter().any(|model| model == configured))
            };
            Ok(TestConnectionOutcome {
                model_count: models.len() as u32,
                model_list_available: true,
                configured_model_listed: listed,
            })
        }
        Err(err) if models_endpoint_missing(&err) => {
            ping(service, config, api_key, token).await?;
            Ok(TestConnectionOutcome {
                model_count: 0,
                model_list_available: false,
                configured_model_listed: None,
            })
        }
        Err(err) => Err(err),
    }
}

fn models_endpoint_missing(err: &AiError) -> bool {
    match err {
        AiError::ModelNotFound => true,
        AiError::ProviderUnavailable(detail) => {
            detail.contains("HTTP 404") || detail.contains("HTTP 405")
        }
        _ => false,
    }
}

/// Minimal chat request proving reachability and key validity.
async fn ping(
    service: &AiService,
    config: &AiProviderConfig,
    api_key: Option<&str>,
    token: &Arc<AtomicBool>,
) -> Result<(), AiError> {
    let model = config.model.trim().to_owned();
    let call = chat_call(
        config,
        api_key,
        &model,
        "You are a connectivity check.",
        "Reply with OK.",
        config.temperature,
        32,
    );
    service.stream_chat(&call, token, &mut |_| {}).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::AiProviderKind;
    use crate::ai::service::AiError;
    use lwh_core::project::SongLanguage;

    #[test]
    fn temperature_resolution_follows_the_profile() {
        // Z.ai clamps into 0..1, OpenAI reasoning omits.
        let zai = AiProviderConfig {
            id: "z".into(),
            kind: AiProviderKind::OpenAiCompatible,
            name: "Z.ai".into(),
            base_url: "https://api.z.ai/api/paas/v4".into(),
            model: "glm-5.3-flash".into(),
            temperature: 1.8,
        };
        let profile = profile_for(&zai, &zai.model);
        assert_eq!(profile.resolved_temperature(zai.temperature), Some(1.0));
        let openai = AiProviderConfig {
            kind: AiProviderKind::OpenAi,
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-6-luna".into(),
            ..zai.clone()
        };
        let profile = profile_for(&openai, &openai.model);
        assert_eq!(profile.resolved_temperature(0.7), None);
    }

    #[test]
    fn output_limits_stay_bounded() {
        assert_eq!(output_limit_for(1), 2560);
        assert_eq!(output_limit_for(3), 3584);
        assert_eq!(output_limit_for(10), 7168);
        assert!(output_limit_for(u32::MAX) <= 8192);
    }

    #[test]
    fn missing_endpoint_detection_only_matches_404_and_405() {
        assert!(models_endpoint_missing(&AiError::ModelNotFound));
        assert!(models_endpoint_missing(&AiError::ProviderUnavailable(
            "HTTP 405: {}".into()
        )));
        assert!(!models_endpoint_missing(&AiError::Unauthorized));
        assert!(!models_endpoint_missing(&AiError::ProviderUnavailable(
            "HTTP 500: boom".into()
        )));
    }

    #[test]
    fn default_request_resolves_provider_model() {
        let config = AiProviderConfig {
            id: "p".into(),
            kind: AiProviderKind::OpenAiCompatible,
            name: "n".into(),
            base_url: String::new(),
            model: "cfg-model".into(),
            temperature: 0.7,
        };
        let request = AiRunRequest {
            language: SongLanguage::De,
            ..AiRunRequest::default()
        };
        assert_eq!(resolve_model(&config, &request), "cfg-model");
    }
}
