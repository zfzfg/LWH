//! Provider adapters (plan S12): one trait per API family describing how to
//! build the chat/models requests and how to read streamed text deltas out
//! of SSE payloads. The actual HTTP streaming lives in [`super::service`].
//!
//! Verified against the providers' docs during implementation:
//! - OpenAI/compatible: `POST {base}/chat/completions`, `stream: true`,
//!   SSE `data:` lines with `choices[0].delta.content`, `[DONE]` terminator.
//! - Anthropic: `POST {base}/v1/messages`, header `x-api-key` +
//!   `anthropic-version: 2023-06-01`, SSE `content_block_delta` events with
//!   `delta.text`.
//! - Gemini: `POST {base}/v1beta/models/{model}:streamGenerateContent?alt=sse`,
//!   key in the `x-goog-api-key` header (never the URL), chunks in
//!   `candidates[].content.parts[].text`.

use serde_json::{Value, json};

use super::{AiProviderConfig, AiProviderKind};

/// Builds requests and extracts deltas for one provider family.
pub trait ProviderAdapter: Send + Sync {
    /// The family this adapter speaks.
    fn kind(&self) -> AiProviderKind;
    /// Streaming chat endpoint for the configured provider.
    fn chat_url(&self, config: &AiProviderConfig) -> String;
    /// Auth (and version) headers; the key travels in headers only.
    fn headers(&self, api_key: Option<&str>) -> Vec<(String, String)>;
    /// JSON body of one streaming chat request.
    fn chat_body(&self, model: &str, system: &str, user: &str, temperature: f64) -> Value;
    /// Text delta of one SSE `data:` payload, if it carries text.
    fn delta_text(&self, data: &Value) -> Option<String>;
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

fn model_ids(data: Option<&Value>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(items) = data.and_then(Value::as_array) {
        for item in items {
            if let Some(id) = item.get("id").and_then(Value::as_str) {
                out.push(id.to_owned());
            }
        }
    }
    out
}

/// OpenAI chat completions and every compatible endpoint (Ollama etc.).
/// The strict OpenAI variant asks for JSON mode; compatible endpoints only
/// get the prompt instruction plus the robust extraction in `parse`.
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

    fn chat_body(&self, model: &str, system: &str, user: &str, temperature: f64) -> Value {
        let mut body = json!({
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "stream": true,
            "temperature": temperature,
        });
        if self.strict {
            body["response_format"] = json!({ "type": "json_object" });
        }
        body
    }

    fn delta_text(&self, data: &Value) -> Option<String> {
        data.get("choices")?
            .as_array()?
            .first()?
            .get("delta")?
            .get("content")?
            .as_str()
            .map(str::to_owned)
            .filter(|text| !text.is_empty())
    }

    fn models_url(&self, config: &AiProviderConfig) -> String {
        join(&config.effective_base_url(), "models")
    }

    fn parse_models(&self, body: &Value) -> Vec<String> {
        model_ids(body.get("data"))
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

    fn chat_body(&self, model: &str, system: &str, user: &str, temperature: f64) -> Value {
        json!({
            "model": model,
            "max_tokens": 1024,
            "stream": true,
            "system": system,
            "messages": [{"role": "user", "content": user}],
            "temperature": temperature,
        })
    }

    fn delta_text(&self, data: &Value) -> Option<String> {
        if data.get("type").and_then(Value::as_str) != Some("content_block_delta") {
            return None;
        }
        let delta = data.get("delta")?;
        if delta.get("type").and_then(Value::as_str) != Some("text_delta") {
            return None;
        }
        delta
            .get("text")?
            .as_str()
            .map(str::to_owned)
            .filter(|text| !text.is_empty())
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
        // The model is filled in by the service via `chat_body_with_model`;
        // `chat_url` alone cannot know it, so it ends at the model path root.
        join(&gemini_base(config), "v1beta/models")
    }

    fn headers(&self, api_key: Option<&str>) -> Vec<(String, String)> {
        match api_key.filter(|key| !key.trim().is_empty()) {
            Some(key) => vec![("x-goog-api-key".into(), key.to_owned())],
            None => Vec::new(),
        }
    }

    fn chat_body(&self, model: &str, system: &str, user: &str, temperature: f64) -> Value {
        // The model travels in the URL path for Gemini (see `gemini_chat_url`).
        let _ = model;
        json!({
            "system_instruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
            },
        })
    }

    fn delta_text(&self, data: &Value) -> Option<String> {
        let mut text = String::new();
        if let Some(candidates) = data.get("candidates").and_then(Value::as_array) {
            for candidate in candidates {
                if let Some(parts) = candidate
                    .get("content")
                    .and_then(|content| content.get("parts"))
                    .and_then(Value::as_array)
                {
                    for part in parts {
                        if let Some(part_text) = part.get("text").and_then(Value::as_str) {
                            text.push_str(part_text);
                        }
                    }
                }
            }
        }
        if text.is_empty() { None } else { Some(text) }
    }

    fn models_url(&self, config: &AiProviderConfig) -> String {
        join(&gemini_base(config), "v1beta/models")
    }

    fn parse_models(&self, body: &Value) -> Vec<String> {
        let mut out = Vec::new();
        if let Some(items) = body.get("models").and_then(Value::as_array) {
            for item in items {
                if let Some(name) = item.get("name").and_then(Value::as_str) {
                    out.push(name.strip_prefix("models/").unwrap_or(name).to_owned());
                }
            }
        }
        out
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
            [("Authorization".to_owned(), "Bearer sk-x".to_owned())]
        );
        let body = adapter.chat_body("gpt-x", "sys", "usr", 0.5);
        assert_eq!(body["response_format"]["type"], "json_object");
        assert_eq!(body["stream"], true);
        let delta = json!({"choices": [{"delta": {"content": "Hallo"}}]});
        assert_eq!(adapter.delta_text(&delta).as_deref(), Some("Hallo"));
        let models = json!({"data": [{"id": "a"}, {"id": "b"}]});
        assert_eq!(adapter.parse_models(&models), ["a", "b"]);

        let compatible = adapter_for(AiProviderKind::OpenAiCompatible);
        let body = compatible.chat_body("llama", "sys", "usr", 0.5);
        assert!(body.get("response_format").is_none(), "{body}");
        assert!(compatible.headers(None).is_empty());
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
        let body = adapter.chat_body("claude-x", "sys", "usr", 0.2);
        assert_eq!(body["system"], "sys");
        assert_eq!(body["messages"][0]["role"], "user");
        let delta = json!({
            "type": "content_block_delta",
            "delta": {"type": "text_delta", "text": "Welt"},
        });
        assert_eq!(adapter.delta_text(&delta).as_deref(), Some("Welt"));
        let ping = json!({"type": "ping"});
        assert_eq!(adapter.delta_text(&ping), None);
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
        let delta = json!({"candidates": [{"content": {"parts": [{"text": "A"}, {"text": "B"}]}}]});
        assert_eq!(adapter.delta_text(&delta).as_deref(), Some("AB"));
        let models = json!({"models": [{"name": "models/gemini-a"}, {"name": "models/gemini-b"}]});
        assert_eq!(adapter.parse_models(&models), ["gemini-a", "gemini-b"]);
    }
}
