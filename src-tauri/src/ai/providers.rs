//! Provider adapters (plan S12, hardened in S14d): one trait per API family
//! describing how to build the chat/models requests and how to read streamed
//! deltas out of SSE payloads. The actual HTTP streaming lives in
//! [`super::service`]; per-provider quirks come from [`super::profiles`].
//!
//! Verified against the providers' docs (2026-12-10):
//! - OpenAI/compatible: `POST {base}/chat/completions`, `stream: true`, SSE
//!   `data:` lines with `choices[0].delta.content`, `[DONE]` terminator.
//!   Z.ai additionally streams `delta.reasoning_content` first and uses
//!   `/api/paas/v4` as its base; error payloads arrive as `{"error": …}`.
//! - Anthropic: `POST {base}/v1/messages`, header `x-api-key` +
//!   `anthropic-version: 2023-06-01`, SSE `content_block_delta` events with
//!   `delta.text`; extended thinking arrives as `thinking_delta`.
//! - Gemini: `POST {base}/v1beta/models/{model}:streamGenerateContent?alt=sse`,
//!   key in the `x-goog-api-key` header (never the URL), chunks in
//!   `candidates[].content.parts[].text` (`thought: true` marks thinking).

use serde_json::{Value, json};

use super::profiles::{JsonMode, ProviderProfile, TokenLimitField};
use super::{AiProviderConfig, AiProviderKind};

/// Everything needed to build one streaming chat body.
pub struct ChatBodyParams<'a> {
    /// Model id (travels in the body except for Gemini, where it is in the URL).
    pub model: &'a str,
    /// System prompt.
    pub system: &'a str,
    /// User prompt.
    pub user: &'a str,
    /// Resolved temperature; `None` omits the parameter (reasoning models).
    pub temperature: Option<f64>,
    /// Output-token budget of this request.
    pub output_limit: u32,
    /// Quirk profile of the provider+model combination.
    pub profile: &'a ProviderProfile,
}

/// One classified SSE payload.
#[derive(Debug, Clone, PartialEq)]
pub enum StreamDelta {
    /// Answer text to accumulate and forward.
    Text(String),
    /// Reasoning/thinking activity: never forwarded as text, but it proves
    /// the provider is alive (idle-timeout reset, S14d).
    Reasoning,
    /// An error payload inside the stream (HTTP 200 with an error event).
    /// Carries the raw JSON so the service can classify it.
    Error(Value),
    /// Nothing usable (ping, usage-only chunk, …).
    None,
}

/// Builds requests and extracts deltas for one provider family.
pub trait ProviderAdapter: Send + Sync {
    /// The family this adapter speaks.
    fn kind(&self) -> AiProviderKind;
    /// Streaming chat endpoint for the configured provider.
    fn chat_url(&self, config: &AiProviderConfig) -> String;
    /// Auth (and version) headers; the key travels in headers only.
    fn headers(&self, api_key: Option<&str>) -> Vec<(String, String)>;
    /// JSON body of one streaming chat request.
    fn chat_body(&self, params: &ChatBodyParams<'_>) -> Value;
    /// Classified delta of one SSE `data:` payload.
    fn delta(&self, data: &Value) -> StreamDelta;
    /// Model-list endpoint.
    fn models_url(&self, config: &AiProviderConfig) -> String;
    /// Model ids of a model-list response body, in provider order.
    fn parse_models(&self, body: &Value) -> Vec<String>;
}

/// The adapter for `kind`.
pub fn adapter_for(kind: AiProviderKind) -> Box<dyn ProviderAdapter> {
    match kind {
        AiProviderKind::OpenAi | AiProviderKind::OpenAiCompatible => Box::new(OpenAiAdapter {
            strict: matches!(kind, AiProviderKind::OpenAi),
        }),
        AiProviderKind::Anthropic => Box::new(AnthropicAdapter),
        AiProviderKind::Gemini => Box::new(GeminiAdapter),
    }
}

fn join(base: &str, path: &str) -> String {
    format!("{}/{path}", base.trim_end_matches('/'))
}

/// Strips a trailing `/v1` so a base copied from the docs does not duplicate.
fn without_version_suffix<'a>(base: &'a str, suffix: &str) -> &'a str {
    base.strip_suffix(suffix).unwrap_or(base)
}

/// Model ids from a `data`/`models` array: `id` first, then `name`.
fn model_ids(items: Option<&Value>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(items) = items.and_then(Value::as_array) {
        for item in items {
            let id = item
                .get("id")
                .and_then(Value::as_str)
                .or_else(|| item.get("name").and_then(Value::as_str));
            if let Some(id) = id {
                out.push(id.strip_prefix("models/").unwrap_or(id).to_owned());
            }
        }
    }
    out
}

fn error_delta(data: &Value) -> Option<StreamDelta> {
    let error = data.get("error")?;
    if error.is_null() {
        return None;
    }
    Some(StreamDelta::Error(error.clone()))
}

/// OpenAI chat completions and every compatible endpoint (Ollama, Z.ai,
/// Experiential Labs gateway, Meta Model API). The profile decides the
/// limit field, JSON mode and extra fields; the service may drop rejected
/// parameters once and remember that for the session.
pub struct OpenAiAdapter {
    strict: bool,
}

impl ProviderAdapter for OpenAiAdapter {
    fn kind(&self) -> AiProviderKind {
        if self.strict {
            AiProviderKind::OpenAi
        } else {
            AiProviderKind::OpenAiCompatible
        }
    }

    fn chat_url(&self, config: &AiProviderConfig) -> String {
        join(&config.effective_base_url(), "chat/completions")
    }

    fn headers(&self, api_key: Option<&str>) -> Vec<(String, String)> {
        match api_key {
            Some(key) if !key.trim().is_empty() => {
                vec![("Authorization".into(), format!("Bearer {key}"))]
            }
            _ => Vec::new(),
        }
    }

    fn chat_body(&self, params: &ChatBodyParams<'_>) -> Value {
        let profile = params.profile;
        let mut body = json!({
            "model": params.model,
            "messages": [
                {"role": "system", "content": params.system},
                {"role": "user", "content": params.user},
            ],
            "stream": true,
        });
        if let Some(object) = body.as_object_mut() {
            if let Some(temperature) = params.temperature {
                object.insert("temperature".into(), json!(temperature));
            }
            match profile.token_limit {
                TokenLimitField::MaxTokens => {
                    object.insert("max_tokens".into(), json!(params.output_limit));
                }
                TokenLimitField::MaxCompletionTokens => {
                    object.insert("max_completion_tokens".into(), json!(params.output_limit));
                }
                TokenLimitField::None => {}
            }
            if profile.json_mode == JsonMode::JsonObject {
                object.insert("response_format".into(), json!({ "type": "json_object" }));
            }
            if let Some(extra_object) = profile.extra_body.as_ref().and_then(Value::as_object) {
                for (key, value) in extra_object {
                    object.insert(key.clone(), value.clone());
                }
            }
        }
        body
    }

    fn delta(&self, data: &Value) -> StreamDelta {
        if let Some(error) = error_delta(data) {
            return error;
        }
        let Some(delta) = data
            .get("choices")
            .and_then(Value::as_array)
            .and_then(|choices| choices.first())
            .and_then(|choice| choice.get("delta"))
        else {
            return StreamDelta::None;
        };
        if let Some(content) = delta
            .get("content")
            .and_then(Value::as_str)
            .filter(|text| !text.is_empty())
        {
            return StreamDelta::Text(content.to_owned());
        }
        // Reasoning arrives on its own field (Z.ai `reasoning_content`,
        // others `reasoning`/`thinking`) and must never become text.
        for field in ["reasoning_content", "reasoning", "thinking"] {
            if delta
                .get(field)
                .and_then(Value::as_str)
                .is_some_and(|text| !text.is_empty())
            {
                return StreamDelta::Reasoning;
            }
        }
        StreamDelta::None
    }

    fn models_url(&self, config: &AiProviderConfig) -> String {
        join(&config.effective_base_url(), "models")
    }

    fn parse_models(&self, body: &Value) -> Vec<String> {
        let from_data = model_ids(body.get("data"));
        if !from_data.is_empty() {
            return from_data;
        }
        model_ids(body.get("models"))
    }
}

/// Anthropic Messages API.
pub struct AnthropicAdapter;

impl ProviderAdapter for AnthropicAdapter {
    fn kind(&self) -> AiProviderKind {
        AiProviderKind::Anthropic
    }

    fn chat_url(&self, config: &AiProviderConfig) -> String {
        join(
            without_version_suffix(&config.effective_base_url(), "/v1"),
            "v1/messages",
        )
    }

    fn headers(&self, api_key: Option<&str>) -> Vec<(String, String)> {
        let mut headers = vec![("anthropic-version".into(), "2023-06-01".into())];
        if let Some(key) = api_key.filter(|key| !key.trim().is_empty()) {
            headers.push(("x-api-key".into(), key.to_owned()));
        }
        headers
    }

    fn chat_body(&self, params: &ChatBodyParams<'_>) -> Value {
        let mut body = json!({
            "model": params.model,
            "max_tokens": params.output_limit,
            "stream": true,
            "system": params.system,
            "messages": [{"role": "user", "content": params.user}],
        });
        if let Some(temperature) = params.temperature {
            body["temperature"] = json!(temperature);
        }
        body
    }

    fn delta(&self, data: &Value) -> StreamDelta {
        if let Some(error) = error_delta(data) {
            return error;
        }
        match data.get("type").and_then(Value::as_str) {
            Some("error") => StreamDelta::Error(data.clone()),
            Some("content_block_delta") => {
                let Some(delta) = data.get("delta") else {
                    return StreamDelta::None;
                };
                match delta.get("type").and_then(Value::as_str) {
                    Some("text_delta") => delta
                        .get("text")
                        .and_then(Value::as_str)
                        .filter(|text| !text.is_empty())
                        .map(|text| StreamDelta::Text(text.to_owned()))
                        .unwrap_or(StreamDelta::None),
                    Some("thinking_delta") | Some("signature_delta") => StreamDelta::Reasoning,
                    _ => StreamDelta::None,
                }
            }
            _ => StreamDelta::None,
        }
    }

    fn models_url(&self, config: &AiProviderConfig) -> String {
        join(
            without_version_suffix(&config.effective_base_url(), "/v1"),
            "v1/models",
        )
    }

    fn parse_models(&self, body: &Value) -> Vec<String> {
        model_ids(body.get("data"))
    }
}

/// Google Gemini generateContent API (key in a header, never in the URL).
pub struct GeminiAdapter;

fn gemini_base(config: &AiProviderConfig) -> String {
    without_version_suffix(&config.effective_base_url(), "/v1beta")
        .trim_end_matches('/')
        .to_owned()
}

impl ProviderAdapter for GeminiAdapter {
    fn kind(&self) -> AiProviderKind {
        AiProviderKind::Gemini
    }

    fn chat_url(&self, config: &AiProviderConfig) -> String {
        // The model is filled in by the service via `gemini_chat_url`;
        // `chat_url` alone cannot know it, so it ends at the model path root.
        join(&gemini_base(config), "v1beta/models")
    }

    fn headers(&self, api_key: Option<&str>) -> Vec<(String, String)> {
        match api_key.filter(|key| !key.trim().is_empty()) {
            Some(key) => vec![("x-goog-api-key".into(), key.to_owned())],
            None => Vec::new(),
        }
    }

    fn chat_body(&self, params: &ChatBodyParams<'_>) -> Value {
        // The model travels in the URL path for Gemini (see `gemini_chat_url`).
        let mut generation_config = json!({
            "responseMimeType": "application/json",
            "maxOutputTokens": params.output_limit,
        });
        if let Some(temperature) = params.temperature {
            generation_config["temperature"] = json!(temperature);
        }
        json!({
            "system_instruction": {"parts": [{"text": params.system}]},
            "contents": [{"role": "user", "parts": [{"text": params.user}]}],
            "generationConfig": generation_config,
        })
    }

    fn delta(&self, data: &Value) -> StreamDelta {
        if let Some(error) = error_delta(data) {
            return error;
        }
        let mut text = String::new();
        let mut thinking = false;
        if let Some(candidates) = data.get("candidates").and_then(Value::as_array) {
            for candidate in candidates {
                if let Some(parts) = candidate
                    .get("content")
                    .and_then(|content| content.get("parts"))
                    .and_then(Value::as_array)
                {
                    for part in parts {
                        if let Some(part_text) = part.get("text").and_then(Value::as_str) {
                            if part.get("thought").and_then(Value::as_bool) == Some(true) {
                                thinking = true;
                            } else {
                                text.push_str(part_text);
                            }
                        }
                    }
                }
            }
        }
        if !text.is_empty() {
            StreamDelta::Text(text)
        } else if thinking {
            StreamDelta::Reasoning
        } else {
            StreamDelta::None
        }
    }

    fn models_url(&self, config: &AiProviderConfig) -> String {
        join(&gemini_base(config), "v1beta/models")
    }

    fn parse_models(&self, body: &Value) -> Vec<String> {
        model_ids(body.get("models"))
    }
}

/// Full Gemini streaming URL including the model (the trait URL lacks it
/// because it is model-dependent); the service uses this for Gemini.
pub fn gemini_chat_url(config: &AiProviderConfig, model: &str) -> String {
    format!(
        "{}/v1beta/models/{model}:streamGenerateContent?alt=sse",
        gemini_base(config)
    )
}

#[cfg(test)]
mod tests {
    use super::super::profiles::profile_for;
    use super::*;

    fn config(kind: AiProviderKind, base_url: &str) -> AiProviderConfig {
        AiProviderConfig {
            id: "p1".into(),
            kind,
            name: "Test".into(),
            base_url: base_url.into(),
            model: "m1".into(),
            temperature: 0.7,
        }
    }

    fn body_for(
        adapter: &dyn ProviderAdapter,
        cfg: &AiProviderConfig,
        model: &str,
        temperature: f64,
    ) -> Value {
        let profile = profile_for(cfg, model);
        adapter.chat_body(&ChatBodyParams {
            model,
            system: "sys",
            user: "usr",
            temperature: profile.resolved_temperature(temperature),
            output_limit: 1024,
            profile: &profile,
        })
    }

    #[test]
    fn openai_adapter_shapes() {
        let adapter = adapter_for(AiProviderKind::OpenAi);
        let cfg = config(AiProviderKind::OpenAi, "https://api.openai.com/v1/");
        assert_eq!(
            adapter.chat_url(&cfg),
            "https://api.openai.com/v1/chat/completions"
        );
        assert_eq!(adapter.models_url(&cfg), "https://api.openai.com/v1/models");
        assert_eq!(
            adapter.headers(Some("sk-x")),
            [("Authorization".to_owned(), format!("Bearer {}", "sk-x"))]
        );
        // Classic model: temperature present, completion-token limit.
        let body = body_for(adapter.as_ref(), &cfg, "gpt-4o", 0.5);
        assert_eq!(body["response_format"]["type"], "json_object");
        assert_eq!(body["temperature"], 0.5);
        assert_eq!(body["max_completion_tokens"], 1024);
        assert_eq!(body["stream"], true);
        // Reasoning model (gpt-6-luna template): no temperature at all.
        let body = body_for(adapter.as_ref(), &cfg, "gpt-6-luna", 0.5);
        assert!(body.get("temperature").is_none(), "{body}");
        assert_eq!(body["max_completion_tokens"], 1024);

        let delta = json!({"choices": [{"delta": {"content": "Hallo"}}]});
        assert_eq!(adapter.delta(&delta), StreamDelta::Text("Hallo".into()));
        // Reasoning-only delta (Z.ai/OpenAI reasoning streams).
        let reasoning = json!({"choices": [{"delta": {"reasoning_content": "denke…"}}]});
        assert_eq!(adapter.delta(&reasoning), StreamDelta::Reasoning);
        let reasoning2 = json!({"choices": [{"delta": {"reasoning": "denke…"}}]});
        assert_eq!(adapter.delta(&reasoning2), StreamDelta::Reasoning);
        // Error payload inside the stream.
        let error = json!({"error": {"code": "model_not_found", "message": "nope"}});
        assert!(matches!(adapter.delta(&error), StreamDelta::Error(_)));
        let models = json!({"data": [{"id": "a"}, {"id": "b"}]});
        assert_eq!(adapter.parse_models(&models), ["a", "b"]);
        // Alternative list shapes.
        assert_eq!(
            adapter.parse_models(&json!({"models": [{"name": "models/x"}]})),
            ["x"]
        );

        let compatible = adapter_for(AiProviderKind::OpenAiCompatible);
        let local = config(
            AiProviderKind::OpenAiCompatible,
            "http://localhost:11434/v1",
        );
        let body = body_for(compatible.as_ref(), &local, "llama", 0.5);
        assert!(body.get("response_format").is_none(), "{body}");
        assert!(compatible.headers(None).is_empty());
    }

    #[test]
    fn zai_v4_base_profile_shapes_body_and_clamps_temperature() {
        let adapter = adapter_for(AiProviderKind::OpenAiCompatible);
        let cfg = config(
            AiProviderKind::OpenAiCompatible,
            "https://api.z.ai/api/paas/v4",
        );
        assert_eq!(
            adapter.chat_url(&cfg),
            "https://api.z.ai/api/paas/v4/chat/completions"
        );
        assert_eq!(
            adapter.models_url(&cfg),
            "https://api.z.ai/api/paas/v4/models"
        );
        let body = body_for(adapter.as_ref(), &cfg, "glm-5.3-flash", 1.8);
        assert_eq!(body["temperature"], 1.0, "{body}");
        assert_eq!(body["max_tokens"], 1024);
        assert_eq!(body["thinking"]["type"], "disabled");
        assert_eq!(body["reasoning_effort"], "low");
        let reasoning = json!({"choices": [{"delta": {"reasoning_content": "hmm"}}]});
        assert_eq!(adapter.delta(&reasoning), StreamDelta::Reasoning);
    }

    #[test]
    fn anthropic_adapter_shapes() {
        let adapter = adapter_for(AiProviderKind::Anthropic);
        let cfg = config(AiProviderKind::Anthropic, "");
        assert_eq!(
            adapter.chat_url(&cfg),
            "https://api.anthropic.com/v1/messages"
        );
        let headers = adapter.headers(Some("k"));
        assert!(headers.contains(&("anthropic-version".into(), "2023-06-01".into())));
        assert!(headers.contains(&("x-api-key".into(), "k".into())));
        let body = body_for(adapter.as_ref(), &cfg, "claude-x", 0.2);
        assert_eq!(body["system"], "sys");
        assert_eq!(body["messages"][0]["role"], "user");
        assert_eq!(body["max_tokens"], 1024);
        let delta = json!({
            "type": "content_block_delta",
            "delta": {"type": "text_delta", "text": "Welt"},
        });
        assert_eq!(adapter.delta(&delta), StreamDelta::Text("Welt".into()));
        let thinking = json!({
            "type": "content_block_delta",
            "delta": {"type": "thinking_delta", "thinking": "…"},
        });
        assert_eq!(adapter.delta(&thinking), StreamDelta::Reasoning);
        let ping = json!({"type": "ping"});
        assert_eq!(adapter.delta(&ping), StreamDelta::None);
        let error = json!({"type": "error", "error": {"type": "overloaded_error"}});
        assert!(matches!(adapter.delta(&error), StreamDelta::Error(_)));
    }

    #[test]
    fn gemini_adapter_shapes() {
        let adapter = adapter_for(AiProviderKind::Gemini);
        let cfg = config(
            AiProviderKind::Gemini,
            "https://generativelanguage.googleapis.com",
        );
        assert_eq!(
            gemini_chat_url(&cfg, "gemini-x"),
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse"
        );
        assert_eq!(
            adapter.headers(Some("gkey")),
            [("x-goog-api-key".to_owned(), "gkey".to_owned())]
        );
        let body = body_for(adapter.as_ref(), &cfg, "gemini-x", 0.4);
        assert_eq!(body["generationConfig"]["maxOutputTokens"], 1024);
        assert_eq!(body["generationConfig"]["temperature"], 0.4);
        let delta = json!({"candidates": [{"content": {"parts": [{"text": "A"}, {"text": "B"}]}}]});
        assert_eq!(adapter.delta(&delta), StreamDelta::Text("AB".into()));
        let thought =
            json!({"candidates": [{"content": {"parts": [{"text": "…", "thought": true}]}}]});
        assert_eq!(adapter.delta(&thought), StreamDelta::Reasoning);
        let models = json!({"models": [{"name": "models/gemini-a"}, {"name": "models/gemini-b"}]});
        assert_eq!(adapter.parse_models(&models), ["gemini-a", "gemini-b"]);
    }
}
