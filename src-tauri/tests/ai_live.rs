//! Live verification of the real AI providers (plan S14d).
//!
//! STRICT (§2.6): this harness reads `env/api-keys.env` at runtime into
//! memory only (own parser, see `ai::harness`), never prints a key, and
//! redacts every output line against all loaded values. It runs only when
//! invoked explicitly: `#[ignore]`d and gated on `LWH_AI_LIVE=1`, started
//! via `pnpm test:ai:live`. `pnpm check` and CI never run it.
//!
//! Budget: at most ~12 requests per provider (guarded below), sequential,
//! small output limits, self-written example contexts only.
#![allow(clippy::print_stderr)]

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use lwh_core::project::SongLanguage;
use lwh_lib::ai::harness::{parse_env_text, redact_all};
use lwh_lib::ai::runner::{RunOutcome, run_task, test_connection};
use lwh_lib::ai::service::{AiError, AiService};
use lwh_lib::ai::{AiProviderConfig, AiProviderKind, AiRunRequest, AiTask};

/// Hard per-provider request budget for one live run (plan S14d).
const MAX_REQUESTS_PER_PROVIDER: usize = 12;
const FAKE_KEY: &str = "sk-lwh-fake-invalid-key-for-live-test";
const UNKNOWN_MODEL: &str = "lwh-nonexistent-model-xyz";

#[derive(Clone)]
struct Row {
    provider: String,
    model: String,
    test: String,
    ok: Option<bool>,
    code: String,
    latency_ms: Option<u128>,
    extra: String,
}

impl Row {
    fn result_label(&self) -> &'static str {
        match self.ok {
            Some(true) => "ok",
            Some(false) => "FAIL",
            None => "übersprungen",
        }
    }

    fn line(&self) -> String {
        let latency = self
            .latency_ms
            .map(|ms| format!("{ms} ms"))
            .unwrap_or_else(|| "–".into());
        format!(
            "| {} | {} | {} | {} | {} | {} | {} |",
            self.provider,
            self.model,
            self.test,
            self.result_label(),
            self.code,
            latency,
            self.extra.replace('|', "/")
        )
    }
}

struct Spec {
    label: &'static str,
    slug: &'static str,
    key_vars: &'static [&'static str],
    base_var: &'static str,
    model_var: &'static str,
    kind: AiProviderKind,
    default_base: &'static str,
    default_model: &'static str,
    needs_key_var: bool,
}

const SPECS: &[Spec] = &[
    Spec {
        label: "Z.ai",
        slug: "zai",
        key_vars: &["ZAI_API_KEY"],
        base_var: "ZAI_BASE_URL",
        model_var: "ZAI_MODEL",
        kind: AiProviderKind::OpenAiCompatible,
        default_base: "https://api.z.ai/api/paas/v4",
        default_model: "glm-5.3-flash",
        needs_key_var: true,
    },
    Spec {
        label: "Experiential Labs",
        slug: "experiential",
        key_vars: &["EXPERIENTIAL_LABS_API_KEY"],
        base_var: "EXPERIENTIAL_LABS_BASE_URL",
        model_var: "EXPERIENTIAL_LABS_MODEL",
        kind: AiProviderKind::OpenAiCompatible,
        default_base: "https://api.experientiallabs.ai/v1",
        default_model: "qwen4-35b-a3b-uncensored:free",
        needs_key_var: true,
    },
    Spec {
        label: "OpenAI",
        slug: "openai",
        key_vars: &["OPENAI_API_KEY"],
        base_var: "OPENAI_BASE_URL",
        model_var: "OPENAI_MODEL",
        kind: AiProviderKind::OpenAi,
        default_base: "https://api.openai.com/v1",
        default_model: "gpt-6-luna",
        needs_key_var: true,
    },
    Spec {
        label: "Muse (Meta)",
        slug: "muse",
        key_vars: &["MODEL_API_KEY", "MUSE_API_KEY"],
        base_var: "MUSE_BASE_URL",
        model_var: "MUSE_MODEL",
        kind: AiProviderKind::OpenAiCompatible,
        default_base: "https://api.meta.ai/v1",
        default_model: "muse-ember-1.1",
        needs_key_var: true,
    },
    Spec {
        label: "Anthropic",
        slug: "anthropic",
        key_vars: &["ANTHROPIC_API_KEY"],
        base_var: "ANTHROPIC_BASE_URL",
        model_var: "ANTHROPIC_MODEL",
        kind: AiProviderKind::Anthropic,
        default_base: "https://api.anthropic.com",
        default_model: "",
        needs_key_var: true,
    },
    Spec {
        label: "Google Gemini",
        slug: "gemini",
        key_vars: &["GEMINI_API_KEY"],
        base_var: "GEMINI_BASE_URL",
        model_var: "GEMINI_MODEL",
        kind: AiProviderKind::Gemini,
        default_base: "https://generativelanguage.googleapis.com",
        default_model: "",
        needs_key_var: true,
    },
    Spec {
        label: "Ollama (lokal)",
        slug: "ollama",
        key_vars: &[],
        base_var: "OLLAMA_BASE_URL",
        model_var: "OLLAMA_MODEL",
        kind: AiProviderKind::OpenAiCompatible,
        default_base: "http://localhost:11434/v1",
        default_model: "",
        needs_key_var: false,
    },
];

fn env_value(map: &HashMap<String, String>, var: &str) -> Option<String> {
    let value = map.get(var)?.trim();
    if value.is_empty() || value.starts_with("your_") {
        return None;
    }
    Some(value.to_owned())
}

fn resolve(
    spec: &Spec,
    map: &HashMap<String, String>,
) -> (AiProviderConfig, Option<String>, Option<String>) {
    let key = spec.key_vars.iter().find_map(|var| env_value(map, var));
    let base = env_value(map, spec.base_var).unwrap_or_else(|| spec.default_base.to_owned());
    let model = env_value(map, spec.model_var).unwrap_or_else(|| spec.default_model.to_owned());
    let config = AiProviderConfig {
        id: format!("live-{}", spec.slug),
        kind: spec.kind,
        name: spec.label.to_owned(),
        base_url: base,
        model: model.clone(),
        temperature: 0.7,
    };
    let skip_reason = if spec.needs_key_var && key.is_none() {
        Some("kein Schlüssel".to_owned())
    } else if !spec.needs_key_var && model.is_empty() && env_value(map, spec.base_var).is_none() {
        Some("nicht konfiguriert (kein OLLAMA_MODEL)".to_owned())
    } else {
        None
    };
    (config, key, skip_reason)
}

fn de_request(task: AiTask, request_id: &str) -> AiRunRequest {
    let mut request = AiRunRequest {
        request_id: request_id.to_owned(),
        task,
        language: SongLanguage::De,
        provider_id: String::new(),
        count: Some(3),
        context_lines: vec![
            "Die Straße glänzt im Regenlicht".into(),
            "Ich trag mein Herz wie ein offnes Tor".into(),
        ],
        section_name: Some("Strophe 1".into()),
        title: Some("Regenlicht".into()),
        mood: Some("nachdenklich".into()),
        theme: Some("Heimweg bei Nacht".into()),
        keywords: vec!["Regen".into(), "Heimweg".into()],
        ..AiRunRequest::default()
    };
    match task {
        AiTask::CompleteLine => {
            request.current_line = Some("Ich lauf allein durch die".into());
        }
        AiTask::RewriteLine => {
            request.current_line = Some("Ich lauf allein durch die kalte Nacht".into());
        }
        AiTask::RhymesInContext => {
            request.target_word = Some("Nacht".into());
            request.rhyme_target = Some("Nacht".into());
            request.rhyme_candidates = vec![
                "wacht".into(),
                "macht".into(),
                "lacht".into(),
                "sacht".into(),
                "Tracht".into(),
            ];
        }
        AiTask::Custom => {
            request.custom_prompt =
                Some("Write three lines about the morning after a long night.".into());
        }
        AiTask::NextLine => {}
    }
    request
}

fn en_request(request_id: &str) -> AiRunRequest {
    AiRunRequest {
        request_id: request_id.to_owned(),
        task: AiTask::NextLine,
        language: SongLanguage::En,
        count: Some(3),
        context_lines: vec![
            "The city sleeps beneath the rain".into(),
            "I keep my heart like an open door".into(),
        ],
        section_name: Some("Verse 1".into()),
        title: Some("Rainlight".into()),
        mood: Some("thoughtful".into()),
        theme: Some("walking home at night".into()),
        keywords: vec!["rain".into(), "home".into()],
        ..AiRunRequest::default()
    }
}

fn first_delta_ms(slot: &Arc<Mutex<Option<Instant>>>, started: Instant) -> Option<u128> {
    slot.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .map(|first| first.duration_since(started).as_millis())
}

async fn timed_task(
    service: &AiService,
    config: &AiProviderConfig,
    key: Option<&str>,
    request: &AiRunRequest,
) -> (Result<RunOutcome, AiError>, Option<u128>, u128) {
    let token = service.begin(&request.request_id);
    let first: Arc<Mutex<Option<Instant>>> = Arc::new(Mutex::new(None));
    let slot = Arc::clone(&first);
    let started = Instant::now();
    let mut on_delta = move |_delta: &str| {
        let mut guard = slot
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if guard.is_none() {
            *guard = Some(Instant::now());
        }
    };
    let result = run_task(service, config, key, request, &token, &mut on_delta).await;
    service.finish(&request.request_id, &token);
    let elapsed = started.elapsed().as_millis();
    let first_ms = first_delta_ms(&first, started);
    (result, first_ms, elapsed)
}

fn task_row(
    spec: &Spec,
    model: &str,
    test: &str,
    result: &Result<RunOutcome, AiError>,
    first_ms: Option<u128>,
    elapsed: u128,
) -> Row {
    match result {
        Ok(outcome) => Row {
            provider: spec.label.into(),
            model: model.into(),
            test: test.into(),
            ok: Some(true),
            code: String::new(),
            latency_ms: Some(elapsed),
            extra: format!(
                "{} Vorschläge, Pfad {}, erstes Delta {}",
                outcome.suggestions.len(),
                outcome.extraction.label(),
                first_ms
                    .map(|ms| format!("{ms} ms"))
                    .unwrap_or_else(|| "–".into())
            ),
        },
        Err(err) => Row {
            provider: spec.label.into(),
            model: model.into(),
            test: test.into(),
            ok: Some(false),
            code: err.code().into(),
            latency_ms: Some(elapsed),
            extra: truncate(&err.to_string(), 120),
        },
    }
}

fn truncate(text: &str, max: usize) -> String {
    let mut out: String = text.chars().take(max).collect();
    if text.chars().count() > max {
        out.push('…');
    }
    out
}

fn skipped_row(spec: &Spec, model: &str, test: &str, reason: &str) -> Row {
    Row {
        provider: spec.label.into(),
        model: model.into(),
        test: test.into(),
        ok: None,
        code: String::new(),
        latency_ms: None,
        extra: reason.into(),
    }
}

async fn run_provider(
    service: &AiService,
    spec: &Spec,
    config: &AiProviderConfig,
    key: Option<String>,
    rows: &mut Vec<Row>,
    say: &dyn Fn(&str),
) {
    let model = config.model.clone();
    let key_ref = key.as_deref();
    let mut requests: usize = 0;
    fn over_budget(
        requests: usize,
        spec: &Spec,
        model: &str,
        test: &str,
        rows: &mut Vec<Row>,
    ) -> bool {
        if requests >= MAX_REQUESTS_PER_PROVIDER {
            rows.push(skipped_row(
                spec,
                model,
                test,
                "Anfragenbudget (12) erreicht",
            ));
            true
        } else {
            false
        }
    }

    // 1) Connection test (model list or chat ping fallback).
    {
        let token = service.begin(&format!("live-conn-{}", spec.slug));
        let started = Instant::now();
        let result = test_connection(service, config, key_ref, &token).await;
        service.finish(&format!("live-conn-{}", spec.slug), &token);
        requests += 1;
        let row = match result {
            Ok(outcome) => {
                let extra = if outcome.model_list_available {
                    format!(
                        "{} Modelle, konfiguriert gelistet: {}",
                        outcome.model_count,
                        match outcome.configured_model_listed {
                            Some(true) => "ja",
                            Some(false) => "nein (Hinweis)",
                            None => "–",
                        }
                    )
                } else {
                    "Keine Modellliste, Chat-Ping ok".to_owned()
                };
                Row {
                    provider: spec.label.into(),
                    model: model.clone(),
                    test: "Verbindung".into(),
                    ok: Some(true),
                    code: String::new(),
                    latency_ms: Some(started.elapsed().as_millis()),
                    extra,
                }
            }
            Err(err) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Verbindung".into(),
                ok: Some(false),
                code: err.code().into(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: truncate(&err.to_string(), 120),
            },
        };
        say(&row.line());
        rows.push(row);
    }

    // 2) Model list on its own.
    if !over_budget(requests, spec, &model, "Modellliste", rows) {
        let token = service.begin(&format!("live-models-{}", spec.slug));
        let started = Instant::now();
        let result = service.list_models(config, key_ref, &token).await;
        service.finish(&format!("live-models-{}", spec.slug), &token);
        requests += 1;
        let row = match result {
            Ok(models) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Modellliste".into(),
                ok: Some(true),
                code: String::new(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: format!(
                    "{} Modelle, konfiguriert enthalten: {}",
                    models.len(),
                    if model.is_empty() {
                        "–"
                    } else if models.iter().any(|entry| entry == &model) {
                        "ja"
                    } else {
                        "nein (Hinweis)"
                    }
                ),
            },
            Err(err) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Modellliste".into(),
                ok: Some(false),
                code: err.code().into(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: truncate(&err.to_string(), 120),
            },
        };
        say(&row.line());
        rows.push(row);
    }

    // 3) All five tasks (DE) plus one EN task.
    if model.is_empty() {
        for task in [
            AiTask::NextLine,
            AiTask::CompleteLine,
            AiTask::RewriteLine,
            AiTask::RhymesInContext,
            AiTask::Custom,
        ] {
            rows.push(skipped_row(
                spec,
                &model,
                &format!("Task {task:?}"),
                "kein Modell",
            ));
        }
        rows.push(skipped_row(
            spec,
            &model,
            "Task nextLine (EN)",
            "kein Modell",
        ));
    } else {
        let de_tasks: [(AiTask, &str); 5] = [
            (AiTask::NextLine, "Task nextLine (DE)"),
            (AiTask::CompleteLine, "Task completeLine (DE)"),
            (AiTask::RewriteLine, "Task rewriteLine (DE)"),
            (AiTask::RhymesInContext, "Task rhymesInContext (DE)"),
            (AiTask::Custom, "Task custom (DE)"),
        ];
        for (index, (task, label)) in de_tasks.iter().enumerate() {
            if over_budget(requests, spec, &model, label, rows) {
                continue;
            }
            let request = de_request(*task, &format!("live-{}-de-{index}", spec.slug));
            let (result, first_ms, elapsed) = timed_task(service, config, key_ref, &request).await;
            requests += 1;
            let row = task_row(spec, &model, label, &result, first_ms, elapsed);
            say(&row.line());
            rows.push(row);
        }
        if !over_budget(requests, spec, &model, "Task nextLine (EN)", rows) {
            let request = en_request(&format!("live-{}-en", spec.slug));
            let (result, first_ms, elapsed) = timed_task(service, config, key_ref, &request).await;
            requests += 1;
            let row = task_row(
                spec,
                &model,
                "Task nextLine (EN)",
                &result,
                first_ms,
                elapsed,
            );
            say(&row.line());
            rows.push(row);
        }

        // 4) Cancellation right after the first delta (plan: < 500 ms).
        if !over_budget(requests, spec, &model, "Abbruch", rows) {
            let request_id = format!("live-{}-cancel", spec.slug);
            let request = de_request(AiTask::NextLine, &request_id);
            let token = service.begin(&request_id);
            let cancelled_at: Arc<Mutex<Option<Instant>>> = Arc::new(Mutex::new(None));
            let slot = Arc::clone(&cancelled_at);
            let timeout_slot = Arc::clone(&cancelled_at);
            let timeout_id = request_id.clone();
            let cancel_id = request_id.clone();
            let service_ref = service;
            let mut on_delta = move |_delta: &str| {
                let mut guard = slot
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                if guard.is_none() {
                    *guard = Some(Instant::now());
                    drop(guard);
                    service_ref.cancel(&cancel_id);
                }
            };
            let started = Instant::now();
            // Reasoning-heavy providers (Muse, S16) may not emit a text delta
            // for a long time – the delta-triggered cancel above would never
            // fire and the run would end as „empty reply“ instead of testing
            // cancellation. Like a user pressing Esc, also cancel after a
            // timeout without any delta (the service polls the token per
            // stream slice, reasoning events included).
            let mut run_fut = Box::pin(run_task(
                service,
                config,
                key_ref,
                &request,
                &token,
                &mut on_delta,
            ));
            let mut no_delta_timeout =
                Box::pin(tokio::time::sleep(std::time::Duration::from_secs(15)));
            let result = tokio::select! {
                r = &mut run_fut => r,
                _ = &mut no_delta_timeout => {
                    {
                        let mut guard = timeout_slot
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner);
                        if guard.is_none() {
                            *guard = Some(Instant::now());
                        }
                    }
                    service.cancel(&timeout_id);
                    run_fut.await
                }
            };
            service.finish(&request_id, &token);
            requests += 1;
            let elapsed = started.elapsed().as_millis();
            let cancel_latency = cancelled_at
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .map(|at| at.elapsed().as_millis());
            let row = match (
                &result,
                cancelled_at
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .is_some(),
            ) {
                (Err(AiError::Cancelled), true) if cancel_latency.is_some_and(|ms| ms < 500) => {
                    Row {
                        provider: spec.label.into(),
                        model: model.clone(),
                        test: "Abbruch".into(),
                        ok: Some(true),
                        code: "cancelled".into(),
                        latency_ms: Some(elapsed),
                        extra: format!(
                            "Abbruch wirksam nach {} ms",
                            cancel_latency.unwrap_or_default()
                        ),
                    }
                }
                (Err(AiError::Cancelled), _) => Row {
                    provider: spec.label.into(),
                    model: model.clone(),
                    test: "Abbruch".into(),
                    ok: Some(false),
                    code: "cancelled".into(),
                    latency_ms: Some(elapsed),
                    extra: "abgebrochen, aber zu langsam oder ohne Delta".into(),
                },
                (Ok(_), _) => Row {
                    provider: spec.label.into(),
                    model: model.clone(),
                    test: "Abbruch".into(),
                    ok: Some(false),
                    code: String::new(),
                    latency_ms: Some(elapsed),
                    extra: "Antwort kam vor dem Abbruch vollständig an".into(),
                },
                (Err(err), _) => Row {
                    provider: spec.label.into(),
                    model: model.clone(),
                    test: "Abbruch".into(),
                    ok: Some(false),
                    code: err.code().into(),
                    latency_ms: Some(elapsed),
                    extra: truncate(&err.to_string(), 120),
                },
            };
            say(&row.line());
            rows.push(row);
        }
    }

    // 5) Error paths: fake key, unknown model, invalid URL, offline host.
    if spec.slug != "ollama"
        && !over_budget(requests, spec, &model, "Fehler: falscher Schlüssel", rows)
    {
        let token = service.begin(&format!("live-fake-{}", spec.slug));
        let started = Instant::now();
        let result = service.list_models(config, Some(FAKE_KEY), &token).await;
        service.finish(&format!("live-fake-{}", spec.slug), &token);
        requests += 1;
        let row = match result {
            Err(err) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: falscher Schlüssel".into(),
                ok: Some(err.code() == "aiUnauthorized"),
                code: err.code().into(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: truncate(&err.to_string(), 120),
            },
            Ok(_) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: falscher Schlüssel".into(),
                ok: Some(false),
                code: String::new(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: "Fake-Schlüssel wurde akzeptiert".into(),
            },
        };
        say(&row.line());
        rows.push(row);
    }

    if !model.is_empty() && !over_budget(requests, spec, &model, "Fehler: unbekanntes Modell", rows)
    {
        let mut request = de_request(AiTask::NextLine, &format!("live-{}-badmodel", spec.slug));
        request.count = Some(1);
        request.model = Some(UNKNOWN_MODEL.to_owned());
        let (result, _first_ms, elapsed) = timed_task(service, config, key_ref, &request).await;
        requests += 1;
        let row = match result {
            Err(err) => {
                // Live quirk (S14d): the Experiential gateway answers an
                // unknown model with an auth-style rejection instead of
                // model_not_found – recorded, not genericized away.
                let gateway_quirk = spec.slug == "experiential" && err.code() == "aiUnauthorized";
                Row {
                    provider: spec.label.into(),
                    model: model.clone(),
                    test: "Fehler: unbekanntes Modell".into(),
                    ok: Some(err.code() == "aiModelNotFound" || gateway_quirk),
                    code: err.code().into(),
                    latency_ms: Some(elapsed),
                    extra: if gateway_quirk {
                        "Gateway-Eigenheit: 401 statt model_not_found (live verifiziert)".to_owned()
                    } else {
                        truncate(&err.to_string(), 120)
                    },
                }
            }
            Ok(_) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: unbekanntes Modell".into(),
                ok: Some(false),
                code: String::new(),
                latency_ms: Some(elapsed),
                extra: "Unbekanntes Modell wurde akzeptiert".into(),
            },
        };
        say(&row.line());
        rows.push(row);
    }

    // Invalid URL and offline host fail locally/at connect time.
    {
        let mut bad_url = config.clone();
        bad_url.base_url = "http://api.example.com/v1".into();
        let token = service.begin(&format!("live-badurl-{}", spec.slug));
        let result = service.list_models(&bad_url, key_ref, &token).await;
        service.finish(&format!("live-badurl-{}", spec.slug), &token);
        let row = match result {
            Err(err) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: ungültige URL".into(),
                ok: Some(err.code() == "aiInvalidUrl"),
                code: err.code().into(),
                latency_ms: None,
                extra: truncate(&err.to_string(), 120),
            },
            Ok(_) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: ungültige URL".into(),
                ok: Some(false),
                code: String::new(),
                latency_ms: None,
                extra: "Remote-HTTP wurde akzeptiert".into(),
            },
        };
        say(&row.line());
        rows.push(row);
    }
    if !over_budget(requests, spec, &model, "Fehler: offline", rows) {
        let mut offline = config.clone();
        offline.base_url = "https://lwh-nonexistent.invalid/v1".into();
        let token = service.begin(&format!("live-offline-{}", spec.slug));
        let started = Instant::now();
        let result = service.list_models(&offline, key_ref, &token).await;
        service.finish(&format!("live-offline-{}", spec.slug), &token);
        requests += 1;
        let row = match result {
            Err(err) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: offline".into(),
                ok: Some(err.code() == "aiOffline"),
                code: err.code().into(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: truncate(&err.to_string(), 120),
            },
            Ok(_) => Row {
                provider: spec.label.into(),
                model: model.clone(),
                test: "Fehler: offline".into(),
                ok: Some(false),
                code: String::new(),
                latency_ms: Some(started.elapsed().as_millis()),
                extra: "Nicht erreichbarer Host wurde akzeptiert".into(),
            },
        };
        say(&row.line());
        rows.push(row);
    }
    let _ = requests;
}

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(|path| path.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."))
}

#[tokio::test(flavor = "current_thread")]
#[ignore = "live AI providers – run via pnpm test:ai:live"]
async fn live_ai_providers() {
    if std::env::var("LWH_AI_LIVE").as_deref() != Ok("1") {
        eprintln!("ai_live übersprungen: LWH_AI_LIVE ist nicht 1 (Start: pnpm test:ai:live)");
        return;
    }
    let root = workspace_root();
    let env_path = root.join("env").join("api-keys.env");
    let mut secrets: Vec<String> = vec![FAKE_KEY.to_owned()];
    let map: HashMap<String, String> = match std::fs::read_to_string(&env_path) {
        Ok(text) => {
            let parsed = parse_env_text(&text);
            // Only key-bearing variables are secrets; model ids and base
            // URLs stay visible in the report (they are not credentials).
            secrets.extend(
                parsed
                    .iter()
                    .filter(|(name, _)| name.contains("KEY"))
                    .map(|(_, value)| value.clone())
                    .filter(|value| value.trim().len() >= 6),
            );
            parsed
        }
        Err(_) => HashMap::new(),
    };
    let say = |line: &str| {
        eprintln!("{}", redact_all(line, &secrets));
    };

    let mut rows: Vec<Row> = Vec::new();
    let service = AiService::new();
    // Optional single-provider runs for diagnosis: LWH_AI_LIVE_ONLY=muse
    let only = std::env::var("LWH_AI_LIVE_ONLY")
        .unwrap_or_default()
        .to_ascii_lowercase();
    for spec in SPECS {
        if !only.is_empty()
            && !spec.slug.contains(&only)
            && !spec.label.to_ascii_lowercase().contains(&only)
        {
            continue;
        }
        let (config, key, skip_reason) = resolve(spec, &map);
        if let Some(reason) = skip_reason {
            let row = skipped_row(spec, &config.model, "–", &reason);
            say(&row.line());
            rows.push(row);
            continue;
        }
        run_provider(&service, spec, &config, key, &mut rows, &say).await;
    }

    let failures = rows.iter().filter(|row| row.ok == Some(false)).count();
    let skipped = rows.iter().filter(|row| row.ok.is_none()).count();
    let passed = rows.iter().filter(|row| row.ok == Some(true)).count();

    let mut report = String::from(
        "# KI-Live-Bericht (S14d)\n\n\
         Redigiert: keine Schlüssel, keine Rohantworten.\n\n\
         | Anbieter | Modell | Test | Ergebnis | Fehlercode | Latenz | Details |\n\
         |---|---|---|---|---|---|---|\n",
    );
    for row in &rows {
        report.push_str(&row.line());
        report.push('\n');
    }
    report.push_str(&format!(
        "\nZusammenfassung: {passed} ok, {failures} FAIL, {skipped} übersprungen.\n"
    ));
    let report = redact_all(&report, &secrets);
    let report_path = root.join("target").join("ai-live-report.md");
    if let Some(parent) = report_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(&report_path, &report);
    say(&format!(
        "ai_live fertig: {passed} ok, {failures} FAIL, {skipped} übersprungen. Bericht: target/ai-live-report.md"
    ));
    assert!(
        failures == 0,
        "{failures} Live-Checks fehlgeschlagen – Details in target/ai-live-report.md"
    );
}
