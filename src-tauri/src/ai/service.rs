//! HTTP service behind `ai_run`/`ai_list_models` (plan S12, hardened in
//! S14d): reqwest with rustls, SSE streaming, bounded retries with backoff
//! (`retry-after` honored), per-request cancellation, an idle timeout
//! between stream events, one-shot parameter fallbacks when a provider
//! rejects a request field (temperature/`response_format`/`thinking`/
//! limit-field name) – remembered per provider+model for the session –
//! stream-side error classification and secret redaction in every error.
//!
//! Only HTTPS is allowed, except plain HTTP on localhost (Ollama & friends).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::Value;

use super::profiles::profile_for;
use super::providers::{ChatBodyParams, StreamDelta, adapter_for, gemini_chat_url};
use super::{AiProviderConfig, AiProviderKind};

/// Total attempts for retryable failures (429/5xx) before streaming starts.
const MAX_ATTEMPTS: u32 = 3;
/// Cap for a server-provided `retry-after` wait.
const MAX_RETRY_AFTER: Duration = Duration::from_secs(30);
/// How often a 400 parameter rejection may be retried with a reduced body
/// (never a loop beyond this bound, plan S14d).
const MAX_PARAM_FALLBACKS: u32 = 2;
/// Poll slice while waiting for the next stream chunk (cancellation and
/// idle-timeout responsiveness).
const STREAM_POLL_SLICE: Duration = Duration::from_millis(200);
/// Default idle timeout between SSE chunks; reasoning chunks count as
/// activity (S14d).
pub const DEFAULT_IDLE_TIMEOUT: Duration = Duration::from_secs(90);
/// Default per-request output-token budget when the caller does not set one.
pub const DEFAULT_OUTPUT_LIMIT: u32 = 1024;

/// Failures of a provider call, mapped to stable frontend error codes in
/// `commands::ai`. Messages never contain key material (see [`redact`]).
#[derive(Debug, thiserror::Error)]
pub enum AiError {
    /// The user cancelled the request.
    #[error("AI request cancelled")]
    Cancelled,
    /// AI is off, the provider is unknown or no model is configured.
    #[error("AI provider not configured: {0}")]
    NotConfigured(String),
    /// Base URL is not HTTPS (and not localhost HTTP).
    #[error("invalid provider URL: {0}")]
    InvalidUrl(String),
    /// The provider kind needs a key and none is stored.
    #[error("no API key stored for this provider")]
    NoKey,
    /// The provider rejected the key (401/403 or an auth error code).
    #[error("the provider rejected the API key")]
    Unauthorized,
    /// Rate limited (429 or a quota error code), after retries.
    #[error("rate limited by the provider{0}")]
    RateLimited(String),
    /// The provider could not be reached at all.
    #[error("provider unreachable: {0}")]
    Offline(String),
    /// The provider did not answer in time (total or idle timeout).
    #[error("AI request timed out")]
    Timeout,
    /// The provider answered 404 or a `model_not_found` error code.
    #[error("model not found at the provider")]
    ModelNotFound,
    /// The reply could not be understood (not JSON, empty, …).
    #[error("could not read the provider reply: {0}")]
    BadResponse(String),
    /// Other provider failure (5xx after retries, unexpected status).
    #[error("provider error: {0}")]
    ProviderUnavailable(String),
}

impl AiError {
    /// Stable machine-readable code (`errors.<code>` in the frontend).
    pub fn code(&self) -> &'static str {
        match self {
            Self::Cancelled => "cancelled",
            Self::NotConfigured(_) => "aiNotConfigured",
            Self::InvalidUrl(_) => "aiInvalidUrl",
            Self::NoKey => "aiNoKey",
            Self::Unauthorized => "aiUnauthorized",
            Self::RateLimited(_) => "aiRateLimited",
            Self::Offline(_) => "aiOffline",
            Self::Timeout => "aiTimeout",
            Self::ModelNotFound => "aiModelNotFound",
            Self::BadResponse(_) => "aiBadResponse",
            Self::ProviderUnavailable(_) => "aiProviderUnavailable",
        }
    }
}

fn percent_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Removes `secret` (raw, `Bearer …` and URL-encoded forms) from diagnostics.
pub fn redact(text: &str, secret: Option<&str>) -> String {
    let Some(secret) = secret.filter(|secret| !secret.trim().is_empty()) else {
        return text.to_owned();
    };
    let mut text = text.replace(secret, "[redacted]");
    text = text.replace(&format!("Bearer {secret}"), "Bearer [redacted]");
    let encoded = percent_encode(secret.trim());
    if encoded != secret {
        text = text.replace(&encoded, "[redacted]");
    }
    text
}

fn truncate(text: &str, max_chars: usize) -> String {
    let mut out: String = text.chars().take(max_chars).collect();
    if text.chars().count() > max_chars {
        out.push('…');
    }
    out
}

/// Validates a provider base URL: HTTPS everywhere, HTTP on localhost only.
pub fn validate_base_url(base: &str) -> Result<reqwest::Url, AiError> {
    let url =
        reqwest::Url::parse(base).map_err(|err| AiError::InvalidUrl(format!("{base}: {err}")))?;
    let host = url.host_str().unwrap_or_default();
    let is_local = matches!(host, "localhost" | "127.0.0.1" | "::1");
    let ok = url.scheme() == "https" || (url.scheme() == "http" && is_local);
    if !ok {
        return Err(AiError::InvalidUrl(format!(
            "{base} (HTTPS required; HTTP only on localhost)"
        )));
    }
    Ok(url)
}

/// Parameter fallbacks learned for one provider+model in this session.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct LearnedCaps {
    /// The provider rejected `temperature`; never send it again.
    pub drop_temperature: bool,
    /// The provider rejected `response_format`.
    pub drop_response_format: bool,
    /// The provider rejected a profile extra field such as `thinking`.
    pub drop_thinking: bool,
    /// The provider rejected `reasoning_effort`.
    pub drop_reasoning_effort: bool,
    /// Forced limit-field choice: `Some(true)` = `max_tokens`,
    /// `Some(false)` = `max_completion_tokens`, `None` = profile default.
    pub force_max_tokens: Option<bool>,
}

/// Owns the HTTP client, in-flight cancellation tokens and learned caps.
pub struct AiService {
    client: reqwest::Client,
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    learned: Mutex<HashMap<String, LearnedCaps>>,
}

impl std::fmt::Debug for AiService {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AiService").finish_non_exhaustive()
    }
}

impl Default for AiService {
    fn default() -> Self {
        Self::new()
    }
}

/// Failure of the send phase: either already classified, or a bare HTTP 400
/// whose (redacted) body the caller may act on with one reduced retry.
enum SendFailure {
    Ai(AiError),
    BadRequest(String),
}

impl AiService {
    /// Creates the service with a rustls client (connect 15 s, total 240 s).
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(240))
            .user_agent("LWH")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            client,
            cancels: Mutex::new(HashMap::new()),
            learned: Mutex::new(HashMap::new()),
        }
    }

    /// Registers a fresh cancellation token for `request_id` (cancelling any
    /// previous run under the same id).
    pub fn begin(&self, request_id: &str) -> Arc<AtomicBool> {
        let token = Arc::new(AtomicBool::new(false));
        let mut guard = self
            .cancels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(previous) = guard.insert(request_id.to_owned(), Arc::clone(&token)) {
            previous.store(true, Ordering::Relaxed);
        }
        token
    }

    /// Cancels the run under `request_id`, if any.
    pub fn cancel(&self, request_id: &str) {
        let guard = self
            .cancels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(token) = guard.get(request_id) {
            token.store(true, Ordering::Relaxed);
        }
    }

    /// Drops the token after a run (success or failure).
    pub fn finish(&self, request_id: &str, token: &Arc<AtomicBool>) {
        let mut guard = self
            .cancels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if guard
            .get(request_id)
            .is_some_and(|current| Arc::ptr_eq(current, token))
        {
            guard.remove(request_id);
        }
    }

    fn cancelled(token: &Arc<AtomicBool>) -> bool {
        token.load(Ordering::Relaxed)
    }

    fn learned_caps(&self, key: &str) -> LearnedCaps {
        self.learned
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .get(key)
            .cloned()
            .unwrap_or_default()
    }

    fn store_caps(&self, key: &str, caps: LearnedCaps) {
        self.learned
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(key.to_owned(), caps);
    }

    /// Sleeps `wait` in small slices so cancellation stays responsive.
    async fn sleep_cancellable(wait: Duration, token: &Arc<AtomicBool>) -> Result<(), AiError> {
        let mut remaining = wait;
        while remaining > Duration::ZERO {
            if Self::cancelled(token) {
                return Err(AiError::Cancelled);
            }
            let slice = remaining.min(Duration::from_millis(100));
            tokio::time::sleep(slice).await;
            remaining -= slice;
        }
        if Self::cancelled(token) {
            return Err(AiError::Cancelled);
        }
        Ok(())
    }

    /// Sends one request, retrying retryable failures (429/5xx/connect)
    /// before streaming starts. A final HTTP 400 is returned undecided so
    /// the caller can retry once with a reduced body (S14d).
    async fn send_with_retry(
        &self,
        make_request: &(dyn Fn() -> reqwest::RequestBuilder + Send + Sync),
        token: &Arc<AtomicBool>,
        secret: Option<&str>,
    ) -> Result<reqwest::Response, SendFailure> {
        let mut attempt: u32 = 0;
        loop {
            if Self::cancelled(token) {
                return Err(SendFailure::Ai(AiError::Cancelled));
            }
            attempt += 1;
            let response = match make_request().send().await {
                Ok(response) => response,
                Err(err) => {
                    if err.is_connect() && attempt < MAX_ATTEMPTS {
                        match Self::sleep_cancellable(backoff(attempt, None), token).await {
                            Ok(()) => continue,
                            Err(err) => return Err(SendFailure::Ai(err)),
                        }
                    }
                    if err.is_timeout() {
                        return Err(SendFailure::Ai(AiError::Timeout));
                    }
                    let message = redact(&err.to_string(), secret);
                    return Err(SendFailure::Ai(AiError::Offline(truncate(&message, 200))));
                }
            };
            let status = response.status();
            if status.is_success() {
                return Ok(response);
            }
            let retry_after = response
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|value| value.to_str().ok())
                .and_then(|value| value.trim().parse::<u64>().ok())
                .map(|secs| Duration::from_secs(secs).min(MAX_RETRY_AFTER));
            let body = truncate(
                &redact(&response.text().await.unwrap_or_default(), secret),
                600,
            );
            if (status.as_u16() == 429 || status.is_server_error()) && attempt < MAX_ATTEMPTS {
                match Self::sleep_cancellable(backoff(attempt, retry_after), token).await {
                    Ok(()) => continue,
                    Err(err) => return Err(SendFailure::Ai(err)),
                }
            }
            if status.as_u16() == 400 {
                return Err(SendFailure::BadRequest(body));
            }
            return Err(SendFailure::Ai(classify_status(
                status.as_u16(),
                retry_after,
                &body,
            )));
        }
    }

    /// Streams one chat completion, forwarding text deltas to `on_delta` and
    /// returning the accumulated reply text. Reasoning deltas count as
    /// activity but are never forwarded.
    pub async fn stream_chat(
        &self,
        call: &ChatCall<'_>,
        token: &Arc<AtomicBool>,
        on_delta: &mut (dyn FnMut(&str) + Send),
    ) -> Result<String, AiError> {
        let config = call.config;
        let key = call.api_key.map(str::trim).filter(|key| !key.is_empty());
        if config.kind.requires_key() && key.is_none() {
            return Err(AiError::NoKey);
        }
        let model = call.model.trim();
        if model.is_empty() {
            return Err(AiError::NotConfigured("no model configured".into()));
        }
        validate_base_url(&config.effective_base_url())?;
        let adapter = adapter_for(config.kind);
        let url = if matches!(config.kind, AiProviderKind::Gemini) {
            gemini_chat_url(config, model)
        } else {
            adapter.chat_url(config)
        };
        let headers = adapter.headers(key);
        let profile = profile_for(config, model);
        let caps_key = format!("{}|{model}", config.id);
        let mut caps = self.learned_caps(&caps_key);
        let build_body = |caps: &LearnedCaps| -> Value {
            let temperature = if caps.drop_temperature {
                None
            } else {
                call.temperature
            };
            let mut body = adapter.chat_body(&ChatBodyParams {
                model,
                system: call.system,
                user: call.user,
                temperature,
                output_limit: call.output_limit.max(1),
                profile: &profile,
            });
            apply_caps(&mut body, caps);
            body
        };
        let mut body = build_body(&caps);
        let client = self.client.clone();

        // Send phase with bounded parameter fallbacks (S14d).
        let mut fallbacks: u32 = 0;
        let response = loop {
            let request_headers = headers.clone();
            let request_url = url.clone();
            let request_body = body.clone();
            let request_client = client.clone();
            let make_request = move || {
                let mut request = request_client.post(&request_url);
                for (name, value) in &request_headers {
                    request = request.header(name.as_str(), value.as_str());
                }
                request.json(&request_body)
            };
            match self.send_with_retry(&make_request, token, key).await {
                Ok(response) => break response,
                Err(SendFailure::Ai(err)) => return Err(err),
                Err(SendFailure::BadRequest(detail)) => {
                    if fallbacks >= MAX_PARAM_FALLBACKS {
                        return Err(classify_status(400, None, &detail));
                    }
                    let mut next_caps = caps.clone();
                    let mut next_body = body.clone();
                    if strip_for_400(&mut next_body, &mut next_caps, &detail)
                        && (next_caps != caps || next_body != body)
                    {
                        self.store_caps(&caps_key, next_caps.clone());
                        caps = next_caps;
                        body = next_body;
                        fallbacks += 1;
                        continue;
                    }
                    return Err(classify_status(400, None, &detail));
                }
            }
        };

        // Streaming phase: idle timeout resets on every chunk (reasoning
        // chunks included), cancellation is polled between chunks.
        let mut full = String::new();
        let mut saw_reasoning = false;
        let mut events_seen: usize = 0;
        let mut finish_reason: Option<String> = None;
        let mut pending: Vec<u8> = Vec::new();
        let mut stream = response.bytes_stream();
        let mut idle_waited = Duration::ZERO;
        loop {
            if Self::cancelled(token) {
                return Err(AiError::Cancelled);
            }
            let chunk = match tokio::time::timeout(STREAM_POLL_SLICE, stream.next()).await {
                Ok(Some(Ok(chunk))) => {
                    idle_waited = Duration::ZERO;
                    chunk
                }
                Ok(Some(Err(err))) => {
                    if Self::cancelled(token) {
                        return Err(AiError::Cancelled);
                    }
                    let message = redact(&err.to_string(), key);
                    return Err(AiError::Offline(truncate(&message, 200)));
                }
                Ok(None) => break,
                Err(_) => {
                    idle_waited += STREAM_POLL_SLICE;
                    if idle_waited >= call.idle_timeout {
                        return Err(AiError::Timeout);
                    }
                    continue;
                }
            };
            pending.extend_from_slice(&chunk);
            while let Some(event_len) = find_event_end(&pending) {
                let event: Vec<u8> = pending.drain(..event_len).collect();
                let text = String::from_utf8_lossy(&event);
                events_seen += 1;
                if let Some(finish) = event_finish_reason(&text) {
                    finish_reason = Some(finish);
                }
                match parse_event(&text, adapter.as_ref(), key) {
                    ParsedEvent::Text(delta) => {
                        full.push_str(&delta);
                        on_delta(&delta);
                    }
                    ParsedEvent::Reasoning => saw_reasoning = true,
                    ParsedEvent::Error(err) => return Err(err),
                    ParsedEvent::None => {}
                }
            }
        }
        if !pending.is_empty() {
            let text = String::from_utf8_lossy(&pending);
            events_seen += 1;
            if let Some(finish) = event_finish_reason(&text) {
                finish_reason = Some(finish);
            }
            match parse_event(&text, adapter.as_ref(), key) {
                ParsedEvent::Text(delta) => {
                    full.push_str(&delta);
                    on_delta(&delta);
                }
                ParsedEvent::Reasoning => saw_reasoning = true,
                ParsedEvent::Error(err) => return Err(err),
                ParsedEvent::None => {}
            }
        }
        if Self::cancelled(token) {
            return Err(AiError::Cancelled);
        }
        if full.trim().is_empty() {
            // Shape diagnostics only (no text content): helps classify
            // provider empties such as reasoning eating the token budget.
            let detail = format!(
                "finish: {}, events: {events_seen}",
                finish_reason.as_deref().unwrap_or("–")
            );
            if saw_reasoning {
                return Err(AiError::BadResponse(format!(
                    "provider sent only reasoning, no answer text ({detail})"
                )));
            }
            return Err(AiError::BadResponse(format!(
                "empty reply from provider ({detail})"
            )));
        }
        Ok(full)
    }

    /// Fetches the provider's model ids (dynamic list, plan S12), following
    /// Gemini `nextPageToken` and Anthropic `after_id` paging (S14d).
    pub async fn list_models(
        &self,
        config: &AiProviderConfig,
        api_key: Option<&str>,
        token: &Arc<AtomicBool>,
    ) -> Result<Vec<String>, AiError> {
        let key = api_key.map(str::trim).filter(|key| !key.is_empty());
        if config.kind.requires_key() && key.is_none() {
            return Err(AiError::NoKey);
        }
        validate_base_url(&config.effective_base_url())?;
        let adapter = adapter_for(config.kind);
        let headers = adapter.headers(key);
        let client = self.client.clone();
        let mut all: Vec<String> = Vec::new();
        let mut page_url = adapter.models_url(config);
        for _page in 0..10 {
            let request_headers = headers.clone();
            let request_url = page_url.clone();
            let request_client = client.clone();
            let make_request = move || {
                let mut request = request_client.get(&request_url);
                for (name, value) in &request_headers {
                    request = request.header(name.as_str(), value.as_str());
                }
                request
            };
            let response = match self.send_with_retry(&make_request, token, key).await {
                Ok(response) => response,
                Err(SendFailure::Ai(err)) => return Err(err),
                Err(SendFailure::BadRequest(detail)) => {
                    return Err(classify_status(400, None, &detail));
                }
            };
            let text = response
                .text()
                .await
                .map_err(|err| AiError::Offline(redact(&err.to_string(), key)))?;
            let body: Value = serde_json::from_str(&text)
                .map_err(|_| AiError::BadResponse("model list is not JSON".into()))?;
            for id in adapter.parse_models(&body) {
                if !all.contains(&id) {
                    all.push(id);
                }
            }
            let next = next_page_url(config, &adapter.models_url(config), &body);
            match next {
                Some(url) => page_url = url,
                None => break,
            }
        }
        Ok(all)
    }
}

/// One streaming chat call (avoids a nine-argument service method).
pub struct ChatCall<'a> {
    /// Provider configuration (base URL, kind).
    pub config: &'a AiProviderConfig,
    /// Stored API key, if the provider has one.
    pub api_key: Option<&'a str>,
    /// Model id to call.
    pub model: &'a str,
    /// System prompt (see `prompts`).
    pub system: &'a str,
    /// User prompt (see `prompts`).
    pub user: &'a str,
    /// Caller-resolved temperature (`None` = omit the parameter, S14d).
    pub temperature: Option<f64>,
    /// Output-token budget of this request.
    pub output_limit: u32,
    /// Idle timeout between stream chunks (reasoning counts as activity).
    pub idle_timeout: Duration,
}

impl<'a> ChatCall<'a> {
    /// A call with the default output limit and idle timeout.
    pub fn new(
        config: &'a AiProviderConfig,
        api_key: Option<&'a str>,
        model: &'a str,
        system: &'a str,
        user: &'a str,
        temperature: Option<f64>,
    ) -> Self {
        Self {
            config,
            api_key,
            model,
            system,
            user,
            temperature,
            output_limit: DEFAULT_OUTPUT_LIMIT,
            idle_timeout: DEFAULT_IDLE_TIMEOUT,
        }
    }
}

fn backoff(attempt: u32, retry_after: Option<Duration>) -> Duration {
    if let Some(wait) = retry_after {
        return wait;
    }
    Duration::from_millis(400 * 2u64.pow(attempt - 1))
}

/// Classifies an HTTP failure by status *and* by the provider's error code
/// in the body (S14d): `model_not_found`, `invalid_api_key`,
/// `insufficient_quota` & friends win over atypical statuses.
fn classify_status(status: u16, retry_after: Option<Duration>, body: &str) -> AiError {
    let lower = body.to_ascii_lowercase();
    if lower.contains("model_not_found")
        || lower.contains("model not found")
        || lower.contains("unknown model")
    {
        return AiError::ModelNotFound;
    }
    if lower.contains("invalid_api_key")
        || lower.contains("incorrect api key")
        || lower.contains("authentication_error")
        || lower.contains("invalid key")
    {
        return AiError::Unauthorized;
    }
    if lower.contains("insufficient_quota")
        || lower.contains("rate_limit")
        || lower.contains("rate limit")
        || lower.contains("too many requests")
    {
        return AiError::RateLimited(match retry_after {
            Some(wait) => format!(" (retry after {}s)", wait.as_secs()),
            None => String::new(),
        });
    }
    match status {
        401 | 403 => AiError::Unauthorized,
        404 => AiError::ModelNotFound,
        429 => AiError::RateLimited(match retry_after {
            Some(wait) => format!(" (retry after {}s)", wait.as_secs()),
            None => String::new(),
        }),
        _ => {
            let detail = if body.is_empty() {
                format!("HTTP {status}")
            } else {
                format!("HTTP {status}: {body}")
            };
            AiError::ProviderUnavailable(detail)
        }
    }
}

/// Applies learned caps to a chat body in place.
fn apply_caps(body: &mut Value, caps: &LearnedCaps) {
    let Some(object) = body.as_object_mut() else {
        return;
    };
    if caps.drop_temperature {
        object.remove("temperature");
        if let Some(generation) = object
            .get_mut("generationConfig")
            .and_then(Value::as_object_mut)
        {
            generation.remove("temperature");
        }
    }
    if caps.drop_response_format {
        object.remove("response_format");
    }
    if caps.drop_thinking {
        object.remove("thinking");
    }
    if caps.drop_reasoning_effort {
        object.remove("reasoning_effort");
    }
    match caps.force_max_tokens {
        Some(true) => rename_field(object, "max_completion_tokens", "max_tokens"),
        Some(false) => rename_field(object, "max_tokens", "max_completion_tokens"),
        None => {}
    }
}

fn rename_field(object: &mut serde_json::Map<String, Value>, from: &str, to: &str) {
    if let Some(value) = object.remove(from) {
        object.insert(to.to_owned(), value);
    }
}

fn body_has_temperature(body: &Value) -> bool {
    body.get("temperature").is_some()
        || body
            .get("generationConfig")
            .and_then(|config| config.get("temperature"))
            .is_some()
}

fn remove_temperature(body: &mut Value) {
    if let Some(object) = body.as_object_mut() {
        object.remove("temperature");
        if let Some(generation) = object
            .get_mut("generationConfig")
            .and_then(Value::as_object_mut)
        {
            generation.remove("temperature");
        }
    }
}

/// Reduces `body` after a 400 parameter rejection and records the lesson in
/// `caps`. Returns whether anything changed (S14d: at most the caller's
/// bounded retries may follow – never a loop).
fn strip_for_400(body: &mut Value, caps: &mut LearnedCaps, error_body: &str) -> bool {
    let lower = error_body.to_ascii_lowercase();
    let mut changed = false;
    if lower.contains("temperature") && body_has_temperature(body) {
        remove_temperature(body);
        caps.drop_temperature = true;
        changed = true;
    }
    if lower.contains("response_format") && body.get("response_format").is_some() {
        if let Some(object) = body.as_object_mut() {
            object.remove("response_format");
        }
        caps.drop_response_format = true;
        changed = true;
    }
    if lower.contains("thinking") && body.get("thinking").is_some() {
        if let Some(object) = body.as_object_mut() {
            object.remove("thinking");
        }
        caps.drop_thinking = true;
        changed = true;
    }
    if lower.contains("reasoning_effort") && body.get("reasoning_effort").is_some() {
        if let Some(object) = body.as_object_mut() {
            object.remove("reasoning_effort");
        }
        caps.drop_reasoning_effort = true;
        changed = true;
    }
    let has_max_tokens = body.get("max_tokens").is_some();
    let has_max_completion = body.get("max_completion_tokens").is_some();
    if has_max_tokens && lower.contains("max_completion_tokens") && !has_max_completion {
        if let Some(object) = body.as_object_mut() {
            rename_field(object, "max_tokens", "max_completion_tokens");
        }
        caps.force_max_tokens = Some(false);
        changed = true;
    } else if has_max_completion && !has_max_tokens && lower.contains("max_tokens") {
        if let Some(object) = body.as_object_mut() {
            rename_field(object, "max_completion_tokens", "max_tokens");
        }
        caps.force_max_tokens = Some(true);
        changed = true;
    }
    if !changed
        && (lower.contains("unsupported")
            || lower.contains("unrecognized")
            || lower.contains("unknown parameter")
            || lower.contains("unexpected"))
    {
        // Generic unknown-parameter rejection: one reduced body without the
        // optional fields we ever send.
        if body_has_temperature(body) {
            remove_temperature(body);
            caps.drop_temperature = true;
            changed = true;
        }
        if body.get("response_format").is_some() {
            if let Some(object) = body.as_object_mut() {
                object.remove("response_format");
            }
            caps.drop_response_format = true;
            changed = true;
        }
        if body.get("thinking").is_some() {
            if let Some(object) = body.as_object_mut() {
                object.remove("thinking");
            }
            caps.drop_thinking = true;
            changed = true;
        }
        if body.get("reasoning_effort").is_some() {
            if let Some(object) = body.as_object_mut() {
                object.remove("reasoning_effort");
            }
            caps.drop_reasoning_effort = true;
            changed = true;
        }
    }
    changed
}

/// Next model-list page URL (Gemini `nextPageToken`, Anthropic `after_id`).
fn next_page_url(config: &AiProviderConfig, first_url: &str, body: &Value) -> Option<String> {
    match config.kind {
        AiProviderKind::Gemini => {
            let token = body
                .get("nextPageToken")
                .and_then(Value::as_str)
                .filter(|token| !token.is_empty())?;
            let mut url = reqwest::Url::parse(first_url).ok()?;
            url.query_pairs_mut()
                .append_pair("pageSize", "100")
                .append_pair("pageToken", token);
            Some(url.to_string())
        }
        AiProviderKind::Anthropic => {
            let has_more = body.get("has_more").and_then(Value::as_bool) == Some(true);
            let last_id = body.get("last_id").and_then(Value::as_str)?;
            if !has_more || last_id.is_empty() {
                return None;
            }
            let mut url = reqwest::Url::parse(first_url).ok()?;
            url.query_pairs_mut()
                .append_pair("limit", "1000")
                .append_pair("after_id", last_id);
            Some(url.to_string())
        }
        _ => None,
    }
}

/// Byte length of the first complete SSE event in `buffer` (blank-line
/// separated, `\n\n` or `\r\n\r\n`).
fn find_event_end(buffer: &[u8]) -> Option<usize> {
    let lf = buffer.windows(2).position(|w| w == b"\n\n").map(|i| i + 2);
    let crlf = buffer
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|i| i + 4);
    match (lf, crlf) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    }
}

/// `choices[0].finish_reason` of one raw SSE event, if the provider sent one.
fn event_finish_reason(event: &str) -> Option<String> {
    for line in event.lines() {
        let line = line.trim_end_matches('\r');
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.strip_prefix(' ').unwrap_or(data).trim();
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        if let Ok(value) = serde_json::from_str::<Value>(data)
            && let Some(finish) = value
                .get("choices")
                .and_then(Value::as_array)
                .and_then(|choices| choices.first())
                .and_then(|choice| choice.get("finish_reason"))
                .and_then(Value::as_str)
                .filter(|finish| !finish.is_empty())
        {
            return Some(finish.to_owned());
        }
    }
    None
}

/// Classified content of one raw SSE event.
enum ParsedEvent {
    Text(String),
    Reasoning,
    Error(AiError),
    None,
}

/// Text/classification of one raw SSE event (`event:`/`data:` lines).
/// Stream-side error payloads become classified errors (S14d) instead of
/// the old misleading “empty reply”.
fn parse_event(
    event: &str,
    adapter: &dyn super::providers::ProviderAdapter,
    secret: Option<&str>,
) -> ParsedEvent {
    let mut payload = String::new();
    let mut event_name: Option<String> = None;
    for line in event.lines() {
        let line = line.trim_end_matches('\r');
        if let Some(name) = line.strip_prefix("event:") {
            event_name = Some(name.trim().to_owned());
        } else if let Some(data) = line.strip_prefix("data:") {
            if !payload.is_empty() {
                payload.push('\n');
            }
            payload.push_str(data.strip_prefix(' ').unwrap_or(data));
        }
    }
    let payload = payload.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return ParsedEvent::None;
    }
    let value: Value = match serde_json::from_str(payload) {
        Ok(value) => value,
        Err(_) => {
            if event_name.as_deref() == Some("error") {
                return ParsedEvent::Error(AiError::ProviderUnavailable(truncate(
                    &redact(payload, secret),
                    200,
                )));
            }
            return ParsedEvent::None;
        }
    };
    match adapter.delta(&value) {
        StreamDelta::Text(text) => ParsedEvent::Text(text),
        StreamDelta::Reasoning => ParsedEvent::Reasoning,
        StreamDelta::Error(error_value) => {
            ParsedEvent::Error(classify_stream_error(&error_value, secret))
        }
        StreamDelta::None => {
            if event_name.as_deref() == Some("error") {
                ParsedEvent::Error(classify_stream_error(&value, secret))
            } else {
                ParsedEvent::None
            }
        }
    }
}

/// Maps a stream error payload (`{"code": …, "message": …}` in some wrapper)
/// to a stable LWH error code.
fn classify_stream_error(value: &Value, secret: Option<&str>) -> AiError {
    let haystack = error_haystack(value).to_ascii_lowercase();
    if haystack.contains("model_not_found")
        || haystack.contains("model not found")
        || haystack.contains("unknown model")
    {
        return AiError::ModelNotFound;
    }
    if haystack.contains("invalid_api_key")
        || haystack.contains("invalid key")
        || haystack.contains("authentication")
        || haystack.contains("unauthorized")
    {
        return AiError::Unauthorized;
    }
    if haystack.contains("insufficient_quota")
        || haystack.contains("rate_limit")
        || haystack.contains("rate limit")
        || haystack.contains("too many requests")
        || haystack.contains("quota")
    {
        return AiError::RateLimited(String::new());
    }
    AiError::ProviderUnavailable(format!(
        "stream error: {}",
        truncate(&redact(&haystack, secret), 200)
    ))
}

fn error_haystack(value: &Value) -> String {
    let mut parts: Vec<String> = Vec::new();
    collect_error_strings(value, &mut parts);
    parts.join(" ")
}

fn collect_error_strings(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(text) => out.push(text.clone()),
        Value::Object(map) => {
            for key in ["code", "type", "message", "error"] {
                if let Some(inner) = map.get(key) {
                    collect_error_strings(inner, out);
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                collect_error_strings(item, out);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::runner::{TestConnectionOutcome, test_connection};
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::Instant;

    /// Serves `responses` (raw HTTP) on consecutive connections and returns
    /// the port plus the captured requests (full request head + body).
    fn serve(responses: Vec<String>) -> (u16, std::thread::JoinHandle<Vec<String>>) {
        serve_with_delay(responses, Duration::ZERO)
    }

    fn serve_with_delay(
        responses: Vec<String>,
        delay_before_write: Duration,
    ) -> (u16, std::thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let mut captured = Vec::new();
            for response in responses {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                loop {
                    let n = stream.read(&mut chunk).unwrap();
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    let head_end = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4);
                    if let Some(head_end) = head_end {
                        let head = String::from_utf8_lossy(&buf[..head_end]).to_lowercase();
                        let len: usize = head
                            .lines()
                            .find_map(|line| {
                                line.strip_prefix("content-length:")
                                    .map(|v| v.trim().parse().unwrap_or(0))
                            })
                            .unwrap_or(0);
                        if buf.len() >= head_end + len {
                            break;
                        }
                    }
                }
                captured.push(String::from_utf8_lossy(&buf).into_owned());
                if !delay_before_write.is_zero() {
                    std::thread::sleep(delay_before_write);
                }
                stream.write_all(response.as_bytes()).unwrap();
                stream.flush().unwrap();
            }
            captured
        });
        (port, handle)
    }

    /// Serves one HTTP 200 response whose body is written in chunks with a
    /// pause before each chunk (idle-timeout tests).
    fn serve_chunks(
        chunks: Vec<(String, Duration)>,
    ) -> (u16, std::thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(10)))
                .unwrap();
            // Read the request head + body (content-length) first.
            let mut buf = Vec::new();
            let mut chunk = [0u8; 4096];
            loop {
                let n = stream.read(&mut chunk).unwrap();
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
                let head_end = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|i| i + 4);
                if let Some(head_end) = head_end {
                    let head = String::from_utf8_lossy(&buf[..head_end]).to_lowercase();
                    let len: usize = head
                        .lines()
                        .find_map(|line| {
                            line.strip_prefix("content-length:")
                                .map(|v| v.trim().parse().unwrap_or(0))
                        })
                        .unwrap_or(0);
                    if buf.len() >= head_end + len {
                        break;
                    }
                }
            }
            let captured = vec![String::from_utf8_lossy(&buf).into_owned()];
            let body_len: usize = chunks.iter().map(|(text, _)| text.len()).sum();
            stream
                .write_all(
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {body_len}\r\nConnection: close\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .unwrap();
            stream.flush().unwrap();
            for (text, delay) in &chunks {
                if !delay.is_zero() {
                    std::thread::sleep(*delay);
                }
                stream.write_all(text.as_bytes()).unwrap();
                stream.flush().unwrap();
            }
            captured
        });
        (port, handle)
    }

    fn http_response(status: &str, content_type: &str, extra_headers: &str, body: &str) -> String {
        format!(
            "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n{extra_headers}Connection: close\r\n\r\n{body}",
            body.len()
        )
    }

    fn compatible_config(port: u16) -> AiProviderConfig {
        AiProviderConfig {
            id: "local".into(),
            kind: AiProviderKind::OpenAiCompatible,
            name: "Local".into(),
            base_url: format!("http://127.0.0.1:{port}/v1"),
            model: "llama-test".into(),
            temperature: 0.7,
        }
    }

    const SSE_BODY: &str = "data: {\"choices\":[{\"delta\":{\"content\":\"{\\\"sug\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"gestions\\\": [\\\"Hallo\\\"]}\"}}]}\n\ndata: [DONE]\n\n";

    fn call<'a>(
        config: &'a AiProviderConfig,
        key: Option<&'a str>,
        model: &'a str,
    ) -> ChatCall<'a> {
        ChatCall::new(config, key, model, "sys", "usr", Some(0.7))
    }

    #[test]
    fn streams_sse_deltas_and_accumulates() {
        let (port, server) = serve(vec![http_response(
            "200 OK",
            "text/event-stream",
            "",
            SSE_BODY,
        )]);
        let service = AiService::new();
        let token = service.begin("r1");
        let config = compatible_config(port);
        let mut deltas = String::new();
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token,
            &mut |delta| deltas.push_str(delta),
        ));
        let full = result.unwrap();
        assert_eq!(full, r#"{"suggestions": ["Hallo"]}"#);
        assert_eq!(deltas, full);
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 1);
        assert!(
            requests[0].contains("POST /v1/chat/completions"),
            "{requests:?}"
        );
    }

    #[test]
    fn retries_429_with_retry_after_then_succeeds() {
        let (port, server) = serve(vec![
            http_response(
                "429 Too Many Requests",
                "application/json",
                "Retry-After: 0\r\n",
                "{}",
            ),
            http_response("200 OK", "text/event-stream", "", SSE_BODY),
        ]);
        let service = AiService::new();
        let token = service.begin("r2");
        let config = compatible_config(port);
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token,
            &mut |_| {},
        ));
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(server.join().unwrap().len(), 2);
    }

    #[test]
    fn unauthorized_is_classified_and_key_never_leaks() {
        let (port, server) = serve(vec![http_response(
            "401 Unauthorized",
            "application/json",
            "",
            "{\"error\":\"bad key [REDACTED]\"}",
        )]);
        let service = AiService::new();
        let token = service.begin("r3");
        let mut config = compatible_config(port);
        config.kind = AiProviderKind::OpenAi;
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, Some("[REDACTED]"), "gpt-x"),
            &token,
            &mut |_| {},
        ));
        let err = result.unwrap_err();
        assert_eq!(err.code(), "aiUnauthorized");
        assert!(!err.to_string().contains("[REDACTED]"), "{err}");
        assert_eq!(server.join().unwrap().len(), 1);
    }

    #[test]
    fn cancelled_token_aborts_before_send() {
        let service = AiService::new();
        let token = service.begin("r4");
        service.cancel("r4");
        let config = compatible_config(1);
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token,
            &mut |_| {},
        ));
        assert!(matches!(result, Err(AiError::Cancelled)));
    }

    #[test]
    fn list_models_parses_and_remote_http_is_rejected() {
        assert!(matches!(
            validate_base_url("http://example.com/v1"),
            Err(AiError::InvalidUrl(_))
        ));
        assert!(validate_base_url("http://localhost:11434/v1").is_ok());
        assert!(validate_base_url("https://api.openai.com/v1").is_ok());

        let (port, server) = serve(vec![http_response(
            "200 OK",
            "application/json",
            "",
            "{\"data\":[{\"id\":\"llama-a\"},{\"id\":\"llama-b\"}]}",
        )]);
        let service = AiService::new();
        let token = service.begin("r5");
        let models = tauri::async_runtime::block_on(service.list_models(
            &compatible_config(port),
            None,
            &token,
        ))
        .unwrap();
        assert_eq!(models, ["llama-a", "llama-b"]);
        let requests = server.join().unwrap();
        assert!(requests[0].contains("GET /v1/models"), "{requests:?}");
    }

    #[test]
    fn reasoning_deltas_are_activity_not_text() {
        let body = "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"denke\"}}]}\n\n\
                    data: {\"choices\":[{\"delta\":{\"content\":\"Antwort\"}}]}\n\n\
                    data: [DONE]\n\n";
        let (port, server) = serve(vec![http_response("200 OK", "text/event-stream", "", body)]);
        let service = AiService::new();
        let token = service.begin("r6");
        let config = compatible_config(port);
        let mut deltas = String::new();
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token,
            &mut |delta| deltas.push_str(delta),
        ));
        assert_eq!(result.unwrap(), "Antwort");
        assert_eq!(deltas, "Antwort");
        server.join().unwrap();
    }

    #[test]
    fn stream_error_event_is_classified_not_empty_reply() {
        let body =
            "data: {\"error\":{\"code\":\"model_not_found\",\"message\":\"no such model\"}}\n\n";
        let (port, server) = serve(vec![http_response("200 OK", "text/event-stream", "", body)]);
        let service = AiService::new();
        let token = service.begin("r7");
        let config = compatible_config(port);
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token,
            &mut |_| {},
        ));
        let err = result.unwrap_err();
        assert_eq!(err.code(), "aiModelNotFound", "{err}");
        server.join().unwrap();
    }

    #[test]
    fn unsupported_temperature_400_falls_back_once_and_is_learned() {
        let (port, server) = serve(vec![
            http_response(
                "400 Bad Request",
                "application/json",
                "",
                "{\"error\":{\"message\":\"Unsupported parameter: 'temperature' is not supported with this model.\",\"code\":\"unsupported_parameter\"}}",
            ),
            http_response("200 OK", "text/event-stream", "", SSE_BODY),
            http_response("200 OK", "text/event-stream", "", SSE_BODY),
        ]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r8");
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token,
            &mut |_| {},
        ));
        assert!(result.is_ok(), "{result:?}");
        // Learned: the next call must not send temperature at all.
        let token2 = service.begin("r8b");
        let result2 = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "llama-test"),
            &token2,
            &mut |_| {},
        ));
        assert!(result2.is_ok(), "{result2:?}");
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 3, "{requests:?}");
        assert!(requests[0].contains("\"temperature\""), "{}", requests[0]);
        assert!(!requests[1].contains("\"temperature\""), "{}", requests[1]);
        assert!(!requests[2].contains("\"temperature\""), "{}", requests[2]);
    }

    #[test]
    fn response_format_rejection_drops_json_mode_once() {
        let (port, server) = serve(vec![
            http_response(
                "400 Bad Request",
                "application/json",
                "",
                "{\"error\":{\"message\":\"response_format is not supported here\",\"code\":\"invalid_request_error\"}}",
            ),
            http_response("200 OK", "text/event-stream", "", SSE_BODY),
        ]);
        let service = AiService::new();
        let mut config = compatible_config(port);
        config.kind = AiProviderKind::OpenAi;
        let token = service.begin("r9");
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, Some("sk-test"), "gpt-4o"),
            &token,
            &mut |_| {},
        ));
        assert!(result.is_ok(), "{result:?}");
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[0].contains("response_format"), "{}", requests[0]);
        assert!(!requests[1].contains("response_format"), "{}", requests[1]);
    }

    #[test]
    fn strip_for_400_drops_thinking_and_renames_limit_field() {
        // Z.ai/GLM-5.3 shape: `thinking: disabled` is rejected on 5.3.
        let mut body = serde_json::json!({
            "model": "glm-5.3-flash",
            "thinking": {"type": "disabled"},
            "max_tokens": 512,
            "temperature": 0.7,
        });
        let mut caps = LearnedCaps::default();
        assert!(strip_for_400(
            &mut body,
            &mut caps,
            "Unsupported parameter: 'thinking' must be enabled for this model"
        ));
        assert!(body.get("thinking").is_none(), "{body}");
        assert!(caps.drop_thinking);

        // OpenAI reasoning shape: `max_tokens` must become
        // `max_completion_tokens`.
        let mut body = serde_json::json!({"model": "gpt-6-luna", "max_tokens": 512});
        let mut caps = LearnedCaps::default();
        assert!(strip_for_400(
            &mut body,
            &mut caps,
            "Unsupported parameter: 'max_tokens' is not supported with this model. \
             Use 'max_completion_tokens' instead."
        ));
        assert_eq!(body["max_completion_tokens"], 512, "{body}");
        assert_eq!(caps.force_max_tokens, Some(false));

        // And the reverse direction for endpoints without the new field.
        let mut body = serde_json::json!({"model": "x", "max_completion_tokens": 512});
        let mut caps = LearnedCaps::default();
        assert!(strip_for_400(
            &mut body,
            &mut caps,
            "'max_completion_tokens' is not supported. Use 'max_tokens' instead."
        ));
        assert_eq!(body["max_tokens"], 512, "{body}");
        assert_eq!(caps.force_max_tokens, Some(true));

        // A `model_not_found` body changes nothing (no pointless retry).
        let mut body = serde_json::json!({"model": "x", "temperature": 0.7});
        let mut caps = LearnedCaps::default();
        assert!(!strip_for_400(
            &mut body,
            &mut caps,
            "{\"code\":\"model_not_found\"}"
        ));
    }

    #[test]
    fn model_not_found_on_400_is_not_retried_as_parameter_error() {
        let (port, server) = serve(vec![http_response(
            "400 Bad Request",
            "application/json",
            "",
            "{\"error\":{\"code\":\"model_not_found\",\"message\":\"The model does not exist\"}}",
        )]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r11");
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "nope"),
            &token,
            &mut |_| {},
        ));
        let err = result.unwrap_err();
        assert_eq!(err.code(), "aiModelNotFound", "{err}");
        assert_eq!(server.join().unwrap().len(), 1);
    }

    #[test]
    fn zai_unknown_model_400_message_is_model_not_found() {
        // Live shape (S14d): HTTP 400, code "1211", "Unknown Model…".
        let (port, server) = serve(vec![http_response(
            "400 Bad Request",
            "application/json",
            "",
            "{\"error\":{\"code\":\"1211\",\"message\":\"Unknown Model, please check the model code.\"}}",
        )]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r11b");
        let result = tauri::async_runtime::block_on(service.stream_chat(
            &call(&config, None, "nope"),
            &token,
            &mut |_| {},
        ));
        let err = result.unwrap_err();
        assert_eq!(err.code(), "aiModelNotFound", "{err}");
        assert_eq!(server.join().unwrap().len(), 1);
    }

    #[test]
    fn idle_timeout_fires_when_stream_stalls() {
        let (port, server) = serve_chunks(vec![
            (
                "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"…\"}}]}\n\n".into(),
                Duration::ZERO,
            ),
            (
                "data: {\"choices\":[{\"delta\":{\"content\":\"zu spät\"}}]}\n\n".into(),
                Duration::from_millis(900),
            ),
        ]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r12");
        let mut chat = call(&config, None, "llama-test");
        chat.idle_timeout = Duration::from_millis(350);
        let started = Instant::now();
        let result =
            tauri::async_runtime::block_on(service.stream_chat(&chat, &token, &mut |_| {}));
        let err = result.unwrap_err();
        assert_eq!(err.code(), "aiTimeout", "{err}");
        assert!(
            started.elapsed() < Duration::from_millis(800),
            "{:?}",
            started.elapsed()
        );
        server.join().unwrap();
    }

    #[test]
    fn frequent_reasoning_chunks_keep_stream_alive() {
        let reasoning = "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"…\"}}]}\n\n";
        let mut chunks: Vec<(String, Duration)> = (0..5)
            .map(|_| (reasoning.to_owned(), Duration::from_millis(120)))
            .collect();
        chunks.push((
            "data: {\"choices\":[{\"delta\":{\"content\":\"da\"}}]}\n\n".into(),
            Duration::from_millis(120),
        ));
        let (port, server) = serve_chunks(chunks);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r13");
        let mut chat = call(&config, None, "llama-test");
        chat.idle_timeout = Duration::from_millis(400);
        let result =
            tauri::async_runtime::block_on(service.stream_chat(&chat, &token, &mut |_| {}));
        assert_eq!(result.unwrap(), "da");
        server.join().unwrap();
    }

    #[test]
    fn gemini_model_paging_is_fully_read() {
        let (port, server) = serve(vec![
            http_response(
                "200 OK",
                "application/json",
                "",
                "{\"models\":[{\"name\":\"models/gemini-a\"}],\"nextPageToken\":\"tok2\"}",
            ),
            http_response(
                "200 OK",
                "application/json",
                "",
                "{\"models\":[{\"name\":\"models/gemini-b\"}]}",
            ),
        ]);
        let service = AiService::new();
        let config = AiProviderConfig {
            id: "gem".into(),
            kind: AiProviderKind::Gemini,
            name: "Gemini".into(),
            base_url: format!("http://127.0.0.1:{port}"),
            model: "gemini-a".into(),
            temperature: 0.7,
        };
        let token = service.begin("r14");
        let models =
            tauri::async_runtime::block_on(service.list_models(&config, Some("gkey"), &token))
                .unwrap();
        assert_eq!(models, ["gemini-a", "gemini-b"]);
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[1].contains("pageToken=tok2"), "{}", requests[1]);
    }

    #[test]
    fn anthropic_model_paging_is_fully_read() {
        let (port, server) = serve(vec![
            http_response(
                "200 OK",
                "application/json",
                "",
                "{\"data\":[{\"id\":\"claude-a\"}],\"has_more\":true,\"last_id\":\"claude-a\"}",
            ),
            http_response(
                "200 OK",
                "application/json",
                "",
                "{\"data\":[{\"id\":\"claude-b\"}],\"has_more\":false,\"last_id\":\"claude-b\"}",
            ),
        ]);
        let service = AiService::new();
        let config = AiProviderConfig {
            id: "ant".into(),
            kind: AiProviderKind::Anthropic,
            name: "Anthropic".into(),
            base_url: format!("http://127.0.0.1:{port}"),
            model: "claude-a".into(),
            temperature: 0.7,
        };
        let token = service.begin("r15");
        let models =
            tauri::async_runtime::block_on(service.list_models(&config, Some("akey"), &token))
                .unwrap();
        assert_eq!(models, ["claude-a", "claude-b"]);
        let requests = server.join().unwrap();
        assert!(requests[1].contains("after_id=claude-a"), "{}", requests[1]);
    }

    #[test]
    fn test_connection_falls_back_to_chat_ping_without_model_list() {
        let (port, server) = serve(vec![
            http_response("404 Not Found", "application/json", "", "{}"),
            http_response("200 OK", "text/event-stream", "", SSE_BODY),
        ]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r16");
        let outcome: TestConnectionOutcome =
            tauri::async_runtime::block_on(test_connection(&service, &config, None, &token))
                .unwrap();
        assert!(!outcome.model_list_available);
        assert_eq!(outcome.model_count, 0);
        assert_eq!(outcome.configured_model_listed, None);
        let requests = server.join().unwrap();
        assert_eq!(requests.len(), 2, "{requests:?}");
        assert!(requests[1].contains("chat/completions"), "{}", requests[1]);
    }

    #[test]
    fn test_connection_reports_missing_configured_model() {
        let (port, server) = serve(vec![http_response(
            "200 OK",
            "application/json",
            "",
            "{\"data\":[{\"id\":\"other-model\"}]}",
        )]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r17");
        let outcome =
            tauri::async_runtime::block_on(test_connection(&service, &config, None, &token))
                .unwrap();
        assert!(outcome.model_list_available);
        assert_eq!(outcome.configured_model_listed, Some(false));
        server.join().unwrap();
    }

    #[test]
    fn runner_retries_an_empty_stream_once() {
        use crate::ai::AiRunRequest;
        use crate::ai::AiTask;
        let empty_sse = "data: [DONE]\n\n";
        let (port, server) = serve(vec![
            http_response("200 OK", "text/event-stream", "", empty_sse),
            http_response("200 OK", "text/event-stream", "", SSE_BODY),
        ]);
        let service = AiService::new();
        let config = compatible_config(port);
        let token = service.begin("r18");
        let request = AiRunRequest {
            task: AiTask::NextLine,
            count: Some(1),
            context_lines: vec!["Eine Zeile zum Anknüpfen".into()],
            ..AiRunRequest::default()
        };
        let outcome = tauri::async_runtime::block_on(crate::ai::runner::run_task(
            &service,
            &config,
            None,
            &request,
            &token,
            &mut |_| {},
        ));
        let outcome = outcome.unwrap();
        assert_eq!(outcome.suggestions.len(), 1);
        assert_eq!(server.join().unwrap().len(), 2);
    }

    #[test]
    fn redact_removes_secret_forms() {
        assert_eq!(
            redact(
                &format!("Bearer {} failed for abc123", "abc123"),
                Some("abc123")
            ),
            "Bearer [redacted] failed for [redacted]"
        );
        assert_eq!(redact("nothing", None), "nothing");
        assert_eq!(
            redact("url abc%20123 end", Some("abc 123")),
            "url [redacted] end"
        );
    }
}
