//! Live-harness helpers (plan S14d, §2.6): an in-memory parser for
//! `env/api-keys.env` and multi-secret output redaction. The live test
//! (`tests/ai_live.rs`, only via `pnpm test:ai:live`) reads the real file
//! through this parser at runtime; nothing here ever logs a value, and the
//! unit tests below prove the redaction with synthetic secrets.

use std::collections::HashMap;

/// Parses `.env` text (`KEY=VALUE`, `#` comments, optional `export`,
/// matching quotes, `=` inside values) into a map. No environment variables
/// are touched and nothing is passed to child processes.
pub fn parse_env_text(text: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for raw_line in text.lines() {
        let line = raw_line
            .trim()
            .strip_prefix('\u{feff}')
            .unwrap_or(raw_line.trim());
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let line = line
            .strip_prefix("export ")
            .map(str::trim_start)
            .unwrap_or(line);
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        if key.is_empty() {
            continue;
        }
        out.insert(key.to_owned(), clean_value(value.trim()));
    }
    out
}

fn clean_value(value: &str) -> String {
    let unquoted = strip_matching_quotes(value);
    if unquoted != value {
        return unquoted.to_owned();
    }
    // Unquoted values end at a trailing " #..." comment.
    match value.find(" #") {
        Some(index) => value[..index].trim().to_owned(),
        None => value.to_owned(),
    }
}

fn strip_matching_quotes(value: &str) -> &str {
    let bytes = value.as_bytes();
    if bytes.len() >= 2 {
        let first = bytes[0];
        let last = bytes[bytes.len() - 1];
        if (first == b'"' || first == b'\'') && last == first {
            return &value[1..value.len() - 1];
        }
    }
    value
}

/// Percent-encodes every byte outside the RFC 3986 unreserved set.
fn url_encode(value: &str) -> String {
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

/// Replaces every secret (raw, `Bearer …`, URL-encoded and a leading
/// 12-character prefix of long secrets) in `text` with `***`.
pub fn redact_all(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_owned();
    for secret in secrets {
        let secret = secret.trim();
        if secret.is_empty() {
            continue;
        }
        out = out.replace(secret, "***");
        out = out.replace(&format!("Bearer {secret}"), "Bearer ***");
        let encoded = url_encode(secret);
        if encoded != secret {
            out = out.replace(&encoded, "***");
        }
        if secret.chars().count() >= 12 {
            let prefix: String = secret.chars().take(12).collect();
            out = out.replace(&prefix, "***");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parser_handles_comments_quotes_and_equals_in_values() {
        let text = "\
# comment\n\
\n\
ZAI_API_KEY=abc=def=ghi\n\
OPENAI_API_KEY=\"quoted value\"\n\
MUSE_API_KEY='single quoted'\n\
export ZAI_MODEL=glm-x\n\
ZAI_BASE_URL=https://api.z.ai/api/paas/v4 # trailing comment\n\
EMPTY=\n\
NO_EQUALS_LINE\n";
        let map = parse_env_text(text);
        assert_eq!(map["ZAI_API_KEY"], "abc=def=ghi");
        assert_eq!(map["OPENAI_API_KEY"], "quoted value");
        assert_eq!(map["MUSE_API_KEY"], "single quoted");
        assert_eq!(map["ZAI_MODEL"], "glm-x");
        assert_eq!(map["ZAI_BASE_URL"], "https://api.z.ai/api/paas/v4");
        assert_eq!(map["EMPTY"], "");
        assert!(!map.contains_key("NO_EQUALS_LINE"));
    }

    #[test]
    fn redaction_removes_every_secret_form() {
        let secret = "sk-fake-1234567890abcdef".to_owned();
        let other = "xpl_deadbeefcafe1234".to_owned();
        let text = format!(
            "failed Bearer {secret} for {secret}; url {} ; other {other}; prefix {}",
            url_encode(&secret),
            &secret[..12]
        );
        let out = redact_all(&text, &[secret.clone(), other]);
        assert!(!out.contains(&secret), "{out}");
        assert!(!out.contains("xpl_deadbeefcafe1234"), "{out}");
        assert!(!out.contains(&secret[..12]), "{out}");
        assert!(out.contains("***"), "{out}");
    }

    #[test]
    fn redaction_ignores_empty_secrets() {
        assert_eq!(
            redact_all("unchanged", &["".into(), "  ".into()]),
            "unchanged"
        );
    }
}
