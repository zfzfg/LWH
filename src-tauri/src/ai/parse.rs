//! Robust extraction of suggestions from a model reply (plan S12).
//!
//! Providers are asked for `{"suggestions": [...]}` (JSON mode where
//! available), but models still wrap, fence or ignore the format. The
//! extraction tries, in order: fenced blocks, the whole reply as JSON, the
//! first balanced JSON object/array inside prose, and finally a cleaned
//! line-per-suggestion fallback.

use serde_json::Value;

/// Longest accepted suggestion (lines longer than this are dropped).
const MAX_SUGGESTION_CHARS: usize = 300;

/// Extracts up to `max` suggestions from `text`; empty input yields none.
pub fn extract_suggestions(text: &str, max: usize) -> Vec<String> {
    if max == 0 || text.trim().is_empty() {
        return Vec::new();
    }
    for candidate in fenced_blocks(text) {
        if let Some(found) = suggestions_from_json(&candidate, max) {
            return found;
        }
    }
    if let Some(found) = suggestions_from_json(text, max) {
        return found;
    }
    if let Some(found) = suggestions_from_embedded_json(text, max) {
        return found;
    }
    linewise(text, max)
}

/// Contents of fenced code blocks (``` optionally tagged), in order.
fn fenced_blocks(text: &str) -> Vec<String> {
    let mut blocks = Vec::new();
    let mut current: Option<String> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            match current.take() {
                Some(block) => blocks.push(block),
                None => current = Some(String::new()),
            }
        } else if let Some(block) = current.as_mut() {
            block.push_str(line);
            block.push('\n');
        }
    }
    if let Some(block) = current {
        blocks.push(block);
    }
    blocks
}

fn clean(items: impl IntoIterator<Item = String>, max: usize) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in items {
        let item = item.trim().trim_matches('"').trim().to_owned();
        if item.is_empty() || item.chars().count() > MAX_SUGGESTION_CHARS {
            continue;
        }
        if !out.contains(&item) {
            out.push(item);
        }
        if out.len() >= max {
            break;
        }
    }
    out
}

fn strings_of(value: &Value) -> Option<Vec<String>> {
    match value {
        Value::Array(items) => {
            let mut out = Vec::new();
            for item in items {
                match item {
                    Value::String(s) => out.push(s.clone()),
                    Value::Object(map) => {
                        if let Some(text) = map.get("text").and_then(Value::as_str) {
                            out.push(text.to_owned());
                        }
                    }
                    _ => {}
                }
            }
            Some(out)
        }
        Value::Object(map) => {
            for key in ["suggestions", "lines", "alternatives", "results"] {
                if let Some(list) = map.get(key).and_then(strings_of) {
                    return Some(list);
                }
            }
            None
        }
        _ => None,
    }
}

fn suggestions_from_json(text: &str, max: usize) -> Option<Vec<String>> {
    let value: Value = serde_json::from_str(text.trim()).ok()?;
    let items = strings_of(&value)?;
    let cleaned = clean(items, max);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

/// First balanced `{...}`/`[...]` slice of `text`, parsed if possible.
fn suggestions_from_embedded_json(text: &str, max: usize) -> Option<Vec<String>> {
    let bytes = text.as_bytes();
    for (start, open) in bytes
        .iter()
        .enumerate()
        .filter_map(|(i, b)| (*b == b'{' || *b == b'[').then_some((i, *b)))
    {
        let close = if open == b'{' { b'}' } else { b']' };
        let mut depth = 0i32;
        let mut in_string = false;
        let mut escaped = false;
        for (index, byte) in bytes.iter().enumerate().skip(start) {
            if in_string {
                if escaped {
                    escaped = false;
                } else if *byte == b'\\' {
                    escaped = true;
                } else if *byte == b'"' {
                    in_string = false;
                }
                continue;
            }
            match byte {
                b'"' => in_string = true,
                b if *b == open => depth += 1,
                b if *b == close => {
                    depth -= 1;
                    if depth == 0 {
                        if let Ok(slice) = std::str::from_utf8(&bytes[start..=index]) {
                            return suggestions_from_json(slice, max);
                        }
                        break;
                    }
                }
                _ => {}
            }
        }
    }
    None
}

fn linewise(text: &str, max: usize) -> Vec<String> {
    let items = text.lines().map(|line| {
        let mut line = line.trim();
        for prefix in ["- ", "• ", "* "] {
            if let Some(stripped) = line.strip_prefix(prefix) {
                line = stripped.trim();
            }
        }
        // Numbered lists: "1. text" / "1) text"
        let digits: usize = line.chars().take_while(char::is_ascii_digit).count();
        if digits > 0 && digits < line.len() {
            let rest = &line[digits..];
            if rest.starts_with(". ") || rest.starts_with(") ") {
                line = rest[2..].trim();
            }
        }
        line.trim_matches('"').trim().to_owned()
    });
    clean(items, max)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_json_object() {
        let text = r#"{"suggestions": ["Zeile eins", "Zeile zwei"]}"#;
        assert_eq!(extract_suggestions(text, 5), ["Zeile eins", "Zeile zwei"]);
    }

    #[test]
    fn fenced_json_and_prose_wrapped() {
        let fenced = "Hier sind Vorschläge:\n```json\n{\"suggestions\": [\"A\"]}\n```\nBitte.";
        assert_eq!(extract_suggestions(fenced, 5), ["A"]);
        let prose = "Klar! {\"suggestions\": [\"B\", \"C\"]} Viel Erfolg!";
        assert_eq!(extract_suggestions(prose, 5), ["B", "C"]);
    }

    #[test]
    fn bare_array_and_text_objects() {
        assert_eq!(extract_suggestions(r#"["x", "y"]"#, 5), ["x", "y"]);
        assert_eq!(
            extract_suggestions(r#"{"suggestions": [{"text": "t1"}]}"#, 5),
            ["t1"]
        );
    }

    #[test]
    fn linewise_fallback_cleans_lists() {
        let text = "1. Erste Zeile\n- Zweite Zeile\n\"Dritte Zeile\"\n\n";
        assert_eq!(
            extract_suggestions(text, 5),
            ["Erste Zeile", "Zweite Zeile", "Dritte Zeile"]
        );
    }

    #[test]
    fn caps_count_dedupes_and_rejects_empty() {
        let text = r#"{"suggestions": ["a", "a", "b", "c"]}"#;
        assert_eq!(extract_suggestions(text, 2), ["a", "b"]);
        assert!(extract_suggestions("   ", 5).is_empty());
        assert!(extract_suggestions("{}", 0).is_empty());
    }
}
