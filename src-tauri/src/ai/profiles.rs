//! Provider profiles (plan S14d, D58): the quirks of each real API family
//! described in one place, detected from the provider kind, the host of the
//! configured base URL and the model id. No schema change to
//! `AiProviderConfig`; the service additionally *learns* per-session
//! fallbacks (see `service`) when a provider rejects a parameter anyway.

use serde_json::{Value, json};

use super::{AiProviderConfig, AiProviderKind};

/// Whether (and in which range) a `temperature` may be sent.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TemperaturePolicy {
    /// Omit the parameter entirely (reasoning models reject it).
    Omit,
    /// Send it, clamped into the range.
    Range(f64, f64),
}

/// Name of the output-limit field of the chat body.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenLimitField {
    /// `max_tokens` (OpenAI-compatible endpoints, Anthropic, Z.ai).
    MaxTokens,
    /// `max_completion_tokens` (OpenAI reasoning models).
    MaxCompletionTokens,
    /// No field (Gemini uses `generationConfig.maxOutputTokens` instead).
    None,
}

/// How JSON output is requested.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JsonMode {
    /// `response_format: {"type": "json_object"}`.
    JsonObject,
    /// Prompt instruction plus robust extraction only.
    PromptOnly,
    /// Gemini `responseMimeType: "application/json"`.
    ResponseMime,
}

/// The quirk profile of one provider+model combination.
#[derive(Debug, Clone, PartialEq)]
pub struct ProviderProfile {
    /// Temperature handling for chat bodies.
    pub temperature: TemperaturePolicy,
    /// Output-limit field name.
    pub token_limit: TokenLimitField,
    /// JSON-mode handling.
    pub json_mode: JsonMode,
    /// Extra top-level body fields (e.g. Z.ai `thinking`), if any.
    pub extra_body: Option<Value>,
}

impl ProviderProfile {
    /// Clamps `temperature` for sending; `None` means “omit the parameter”.
    pub fn resolved_temperature(&self, temperature: f64) -> Option<f64> {
        match self.temperature {
            TemperaturePolicy::Omit => None,
            TemperaturePolicy::Range(min, max) => Some(if temperature.is_finite() {
                temperature.clamp(min, max)
            } else {
                0.7
            }),
        }
    }

    /// Whether the UI should hide the temperature slider for this profile.
    pub fn temperature_supported(&self) -> bool {
        !matches!(self.temperature, TemperaturePolicy::Omit)
    }
}

fn host_of(base_url: &str) -> String {
    reqwest::Url::parse(base_url)
        .ok()
        .and_then(|url| url.host_str().map(str::to_owned))
        .unwrap_or_default()
        .to_ascii_lowercase()
}

/// OpenAI reasoning-model families that reject `temperature` and need
/// `max_completion_tokens` (o-series and the GPT-5/GPT-6 generations).
fn is_openai_reasoning_model(model: &str) -> bool {
    let model = model.trim().to_ascii_lowercase();
    model.starts_with("o1")
        || model.starts_with("o3")
        || model.starts_with("o4")
        || model.contains("gpt-5")
        || model.contains("gpt-6")
}

/// The profile for `config` calling `model` (S14d, checked against the
/// providers' current docs on 2026-12-10).
pub fn profile_for(config: &AiProviderConfig, model: &str) -> ProviderProfile {
    let host = host_of(&config.effective_base_url());
    match config.kind {
        AiProviderKind::OpenAi => {
            if is_openai_reasoning_model(model) {
                ProviderProfile {
                    temperature: TemperaturePolicy::Omit,
                    token_limit: TokenLimitField::MaxCompletionTokens,
                    json_mode: JsonMode::JsonObject,
                    extra_body: None,
                }
            } else {
                ProviderProfile {
                    temperature: TemperaturePolicy::Range(0.0, 2.0),
                    token_limit: TokenLimitField::MaxCompletionTokens,
                    json_mode: JsonMode::JsonObject,
                    extra_body: None,
                }
            }
        }
        AiProviderKind::Anthropic => ProviderProfile {
            // Anthropic accepts 0..=1; `max_tokens` is mandatory there.
            temperature: TemperaturePolicy::Range(0.0, 1.0),
            token_limit: TokenLimitField::MaxTokens,
            json_mode: JsonMode::PromptOnly,
            extra_body: None,
        },
        AiProviderKind::Gemini => ProviderProfile {
            temperature: TemperaturePolicy::Range(0.0, 2.0),
            token_limit: TokenLimitField::None,
            json_mode: JsonMode::ResponseMime,
            extra_body: None,
        },
        AiProviderKind::OpenAiCompatible => {
            if host == "api.z.ai" || host.ends_with(".z.ai") {
                // Z.ai (GLM): temperature is 0..1, the limit is `max_tokens`,
                // JSON mode exists, and GLM-4.6+ accepts a `thinking` object
                // (GLM-5.3 always reasons and rejects `disabled`; the service
                // learns that fallback from the 400 reply).
                ProviderProfile {
                    temperature: TemperaturePolicy::Range(0.0, 1.0),
                    token_limit: TokenLimitField::MaxTokens,
                    json_mode: JsonMode::JsonObject,
                    // Short lyric tasks do not need deep reasoning; the
                    // live run showed max-effort reasoning eating the whole
                    // output budget before any answer text (S14d).
                    extra_body: Some(
                        json!({ "thinking": { "type": "disabled" }, "reasoning_effort": "low" }),
                    ),
                }
            } else if host == "api.meta.ai" {
                // Meta Model API (Muse): OpenAI-compatible chat completions
                // at /v1 with structured output support.
                ProviderProfile {
                    temperature: TemperaturePolicy::Range(0.0, 2.0),
                    token_limit: TokenLimitField::MaxTokens,
                    json_mode: JsonMode::JsonObject,
                    extra_body: None,
                }
            } else {
                // Experiential Labs gateway, Ollama and any other compatible
                // endpoint: prompt-only JSON (the gateway forwards to many
                // backends), `max_tokens`, temperature 0..2.
                ProviderProfile {
                    temperature: TemperaturePolicy::Range(0.0, 2.0),
                    token_limit: TokenLimitField::MaxTokens,
                    json_mode: JsonMode::PromptOnly,
                    extra_body: None,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config(kind: AiProviderKind, base_url: &str) -> AiProviderConfig {
        AiProviderConfig {
            id: "p1".into(),
            kind,
            name: "Test".into(),
            base_url: base_url.into(),
            model: "m".into(),
            temperature: 0.7,
        }
    }

    #[test]
    fn template_urls_get_the_right_profiles() {
        // Z.ai template (env/api-keys.env.example): /v4 base, GLM model.
        let zai = config(
            AiProviderKind::OpenAiCompatible,
            "https://api.z.ai/api/paas/v4",
        );
        let profile = profile_for(&zai, "glm-5.3-flash");
        assert_eq!(profile.temperature, TemperaturePolicy::Range(0.0, 1.0));
        assert_eq!(profile.token_limit, TokenLimitField::MaxTokens);
        assert_eq!(profile.resolved_temperature(1.8), Some(1.0));

        // OpenAI template: GPT-6 Luna is a reasoning model.
        let openai = config(AiProviderKind::OpenAi, "https://api.openai.com/v1");
        let profile = profile_for(&openai, "gpt-6-luna");
        assert_eq!(profile.temperature, TemperaturePolicy::Omit);
        assert_eq!(profile.token_limit, TokenLimitField::MaxCompletionTokens);
        assert_eq!(profile.resolved_temperature(0.7), None);
        // Classic models keep temperature but still use the new limit field.
        let classic = profile_for(&openai, "gpt-4o");
        assert_eq!(classic.temperature, TemperaturePolicy::Range(0.0, 2.0));

        // Muse (Meta) template: OpenAI-compatible with JSON mode.
        let muse = config(AiProviderKind::OpenAiCompatible, "https://api.meta.ai/v1");
        let profile = profile_for(&muse, "muse-ember-1.1");
        assert_eq!(profile.json_mode, JsonMode::JsonObject);
        assert_eq!(profile.token_limit, TokenLimitField::MaxTokens);

        // Experiential Labs + Ollama: prompt-only JSON.
        let expl = config(
            AiProviderKind::OpenAiCompatible,
            "https://api.experientiallabs.ai/v1",
        );
        assert_eq!(
            profile_for(&expl, "qwen4-35b-a3b-uncensored:free").json_mode,
            JsonMode::PromptOnly
        );
        let ollama = config(AiProviderKind::OpenAiCompatible, "");
        assert_eq!(
            profile_for(&ollama, "llama3").json_mode,
            JsonMode::PromptOnly
        );
    }

    #[test]
    fn reasoning_detection_covers_the_families() {
        for model in [
            "o1-mini",
            "o3",
            "o4-mini",
            "gpt-5",
            "gpt-5-mini",
            "gpt-6-luna",
            "GPT-6-Luna",
        ] {
            assert!(is_openai_reasoning_model(model), "{model}");
        }
        for model in ["gpt-4o", "gpt-4.1", "llama3"] {
            assert!(!is_openai_reasoning_model(model), "{model}");
        }
    }
}
