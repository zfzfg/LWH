//! HTTP service behind `ai_run`/`ai_list_models` (plan S12): reqwest with
//! rustls, SSE streaming, bounded retries with backoff (plan: `retry-after`
//! honored), per-request cancellation and secret redaction in every error.
//!
//! Only HTTPS is allowed, except plain HTTP on localhost (Ollama & friends).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use serde_json::Value;

use super::providers::{adapter_for, gemini_chat_url};
use super::{AiProviderConfig, AiProviderKind};

/// Total attempts for retryable failures (429/5xx) before streaming starts.
const MAX_ATTEMPTS: u32 = 3;
/// Cap for a server-provided `retry-after` wait.
const MAX_RETRY_AFTER: Duration = Duration::from_secs(30);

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
    /// The provider rejected the key (401/403).
    #[error("the provider rejected the API key")]
    Unauthorized,
    /// Rate limited (429), after retries.
    #[error("rate limited by the provider{0}")]
    RateLimited(String),
    /// The provider could not be reached at all.
    #[error("provider unreachable: {0}")]
    Offline(String),
    /// The provider did not answer in time.
    #[error("AI request timed out")]
    Timeout,
    /// The provider answered 404 (model name unknown there).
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

/// Removes `secret` (and its `Bearer …` form) from diagnostic text.
pub fn redact(text: &str, secret: Option<&str>) -> String {
    let Some(secret) = secret.filter(|secret| !secret.trim().is_empty()) else {
        return text.to_owned();
    };
    let text = text.replace(secret, "[redacted]");
    text.replace(&format!("Bearer {secret}"), "Bearer [redacted]")
        .replace(&format!("Bearer {}", secret.trim()), "Bearer [redacted]")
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

/// Owns the HTTP client and the in-flight cancellation tokens.
pub struct AiService {
    client: reqwest::Client,
    cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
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

    /// Builds the request of one attempt and classifies failures. Retryable
    /// statuses (429/5xx) are retried before returning the response; every
    /// other failure is final. The returned response is a 2xx the caller
    /// streams or reads.
    async fn send_with_retry(
        &self,
        make_request: &(dyn Fn() -> reqwest::RequestBuilder + Send + Sync),
        token: &Arc<AtomicBool>,
        secret: Option<&str>,
    ) -> Result<reqwest::Response, AiError> {
        let mut attempt: u32 = 0;
        loop {
            if Self::cancelled(token) {
                return Err(AiError::Cancelled);
            }
            attempt += 1;
            let response = match make_request().send().await {
                Ok(response) => response,
                Err(err) => {
                    if err.is_connect() && attempt < MAX_ATTEMPTS {
                        Self::sleep_cancellable(backoff(attempt, None), token).await?;
                        continue;
                    }
                    if err.is_timeout() {
                        return Err(AiError::Timeout);
                    }
                    let message = redact(&err.to_string(), secret);
                    return Err(AiError::Offline(truncate(&message, 200)));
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
                300,
            );
            if (status.as_u16() == 429 || status.is_server_error()) && attempt < MAX_ATTEMPTS {
                Self::sleep_cancellable(backoff(attempt, retry_after), token).await?;
                continue;
            }
            return Err(classify_status(status.as_u16(), retry_after, &body));
        }
    }

    /// Streams one chat completion, forwarding text deltas to `on_delta` and
    /// returning the accumulated reply text.
    pub async fn stream_chat(
        &self,
        call: &ChatCall<'_>,
        token: &Arc<AtomicBool>,
        on_delta: &mut (dyn FnMut(&str) + Send),
    ) -> Result<String, AiError> {
        let config = call.config;
        let api_key = call.api_key;
        let model = call.model;
        let system = call.system;
        let user = call.user;
        let temperature = call.temperature;
        let key = api_key.map(str::trim).filter(|key| !key.is_empty());
        if config.kind.requires_key() && key.is_none() {
            return Err(AiError::NoKey);
        }
        if model.trim().is_empty() {
            return Err(AiError::NotConfigured("no model configured".into()));
        }
        validate_base_url(&config.effective_base_url())?;
        let adapter = adapter_for(config.kind);
        let url = if matches!(config.kind, AiProviderKind::Gemini) {
            gemini_chat_url(config, model.trim())
        } else {
            adapter.chat_url(config)
        };
        let headers = adapter.headers(key);
        let body = adapter.chat_body(model.trim(), system, user, temperature);
        let client = self.client.clone();
        let make_request = move || {
            let mut request = client.post(&url);
            for (name, value) in &headers {
                request = request.header(name.as_str(), value.as_str());
            }
            request.json(&body)
        };
        let response = self.send_with_retry(&make_request, token, key).await?;
        let mut full = String::new();
        let mut pending: Vec<u8> = Vec::new();
        let mut stream = response.bytes_stream();
        loop {
            if Self::cancelled(token) {
                return Err(AiError::Cancelled);
            }
            let chunk = match stream.next().await {
                Some(Ok(chunk)) => chunk,
                Some(Err(err)) => {
                    if Self::cancelled(token) {
                        return Err(AiError::Cancelled);
                    }
                    let message = redact(&err.to_string(), key);
                    return Err(AiError::Offline(truncate(&message, 200)));
                }
                None => break,
            };
            pending.extend_from_slice(&chunk);
            while let Some(event_len) = find_event_end(&pending) {
                let event: Vec<u8> = pending.drain(..event_len).collect();
                let text = String::from_utf8_lossy(&event);
                if let Some(delta) = delta_of(&text, adapter.as_ref()) {
                    full.push_str(&delta);
                    on_delta(&delta);
                }
            }
        }
        if !pending.is_empty() {
            let text = String::from_utf8_lossy(&pending);
            if let Some(delta) = delta_of(&text, adapter.as_ref()) {
                full.push_str(&delta);
                on_delta(&delta);
            }
        }
        if Self::cancelled(token) {
            return Err(AiError::Cancelled);
        }
        if full.trim().is_empty() {
            return Err(AiError::BadResponse("empty reply from provider".into()));
        }
        Ok(full)
    }

    /// Fetches the provider's model ids (dynamic list, plan S12).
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
        let url = adapter.models_url(config);
        let headers = adapter.headers(key);
        let client = self.client.clone();
        let make_request = move || {
            let mut request = client.get(&url);
            for (name, value) in &headers {
                request = request.header(name.as_str(), value.as_str());
            }
            request
        };
        let response = self.send_with_retry(&make_request, token, key).await?;
        let text = response
            .text()
            .await
            .map_err(|err| AiError::Offline(redact(&err.to_string(), key)))?;
        let body: Value = serde_json::from_str(&text)
            .map_err(|_| AiError::BadResponse("model list is not JSON".into()))?;
        Ok(adapter.parse_models(&body))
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
    /// Sampling temperature (already resolved by the caller).
    pub temperature: f64,
}

fn backoff(attempt: u32, retry_after: Option<Duration>) -> Duration {
    if let Some(wait) = retry_after {
        return wait;
    }
    Duration::from_millis(400 * 2u64.pow(attempt - 1))
}

fn classify_status(status: u16, retry_after: Option<Duration>, body: &str) -> AiError {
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

/// Text delta of one raw SSE event (`data:` lines), if it carries text.
fn delta_of(event: &str, adapter: &dyn super::providers::ProviderAdapter) -> Option<String> {
    let mut payload = String::new();
    for line in event.lines() {
        if let Some(data) = line.trim_end_matches('\r').strip_prefix("data:") {
            if !payload.is_empty() {
                payload.push('\n');
            }
            payload.push_str(data.strip_prefix(' ').unwrap_or(data));
        }
    }
    let payload = payload.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let value: Value = serde_json::from_str(payload).ok()?;
    adapter.delta_text(&value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    /// Serves `responses` (raw HTTP) on consecutive connections and returns
    /// the port plus the captured request heads (request line + headers).
    fn serve(responses: Vec<String>) -> (u16, std::thread::JoinHandle<Vec<String>>) {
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
                // Read headers, then the body by content-length.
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
                captured.push(
                    String::from_utf8_lossy(&buf)
                        .lines()
                        .next()
                        .unwrap_or("")
                        .to_owned(),
                );
                stream.write_all(response.as_bytes()).unwrap();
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
        let call = ChatCall {
            config: &config,
            api_key: None,
            model: "llama-test",
            system: "sys",
            user: "usr",
            temperature: 0.7,
        };
        let mut deltas = String::new();
        let result =
            tauri::async_runtime::block_on(
                service.stream_chat(&call, &token, &mut |delta| deltas.push_str(delta)),
            );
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
        let call = ChatCall {
            config: &config,
            api_key: None,
            model: "llama-test",
            system: "sys",
            user: "usr",
            temperature: 0.7,
        };
        let result =
            tauri::async_runtime::block_on(service.stream_chat(&call, &token, &mut |_| {}));
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(server.join().unwrap().len(), 2);
    }

    #[test]
    fn unauthorized_is_classified_and_key_never_leaks() {
        let (port, server) = serve(vec![http_response(
            "401 Unauthorized",
            "application/json",
            "",
            "{\"error\":\"bad key sk-secret-123\"}",
        )]);
        let service = AiService::new();
        let token = service.begin("r3");
        let mut config = compatible_config(port);
        config.kind = AiProviderKind::OpenAi;
        let call = ChatCall {
            config: &config,
            api_key: Some("sk-secret-123"),
            model: "gpt-x",
            system: "sys",
            user: "usr",
            temperature: 0.7,
        };
        let result =
            tauri::async_runtime::block_on(service.stream_chat(&call, &token, &mut |_| {}));
        let err = result.unwrap_err();
        assert_eq!(err.code(), "aiUnauthorized");
        assert!(!err.to_string().contains("sk-secret-123"), "{err}");
        assert_eq!(server.join().unwrap().len(), 1);
    }

    #[test]
    fn cancelled_token_aborts_before_send() {
        let service = AiService::new();
        let token = service.begin("r4");
        service.cancel("r4");
        let config = compatible_config(1);
        let call = ChatCall {
            config: &config,
            api_key: None,
            model: "llama-test",
            system: "sys",
            user: "usr",
            temperature: 0.7,
        };
        let result =
            tauri::async_runtime::block_on(service.stream_chat(&call, &token, &mut |_| {}));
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
    fn redact_removes_secret_forms() {
        assert_eq!(
            redact("Bearer abc123 failed for abc123", Some("abc123")),
            "Bearer [redacted] failed for [redacted]"
        );
        assert_eq!(redact("nothing", None), "nothing");
    }
}
