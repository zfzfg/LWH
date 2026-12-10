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

/// Which extraction stage produced the suggestions (live report, S14d).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExtractionPath {
    /// A fenced code block held the JSON.
    Fenced,
    /// The (think-stripped) reply parsed as JSON as a whole.
    Json,
    /// A balanced JSON object/array embedded in prose parsed.
    Embedded,
    /// Truncated JSON: the complete strings before the cut were salvaged.
    Salvaged,
    /// Cleaned line-per-suggestion fallback.
    Lines,
}

impl ExtractionPath {
    /// Short label for reports.
    pub fn label(self) -> &'static str {
        match self {
            Self::Fenced => "fence",
            Self::Json => "json",
            Self::Embedded => "embedded",
            Self::Salvaged => "salvaged",
            Self::Lines => "lines",
        }
    }
}

/// Extracts up to `max` suggestions from `text`; empty input yields none.
pub fn extract_suggestions(text: &str, max: usize) -> Vec<String> {
    extract_suggestions_report(text, max).0
}

/// Like [`extract_suggestions`], plus the stage that succeeded.
pub fn extract_suggestions_report(text: &str, max: usize) -> (Vec<String>, ExtractionPath) {
    if max == 0 || text.trim().is_empty() {
        return (Vec::new(), ExtractionPath::Lines);
    }
    let stripped = strip_think_blocks(text);
    let text = stripped.as_str();
    for candidate in fenced_blocks(text) {
        if let Some(found) = suggestions_from_json(&candidate, max) {
            return (found, ExtractionPath::Fenced);
        }
    }
    if let Some(found) = suggestions_from_json(text, max) {
        return (found, ExtractionPath::Json);
    }
    if let Some(found) = suggestions_from_embedded_json(text, max) {
        return (found, ExtractionPath::Embedded);
    }
    if let Some(found) = salvage_truncated(text, max) {
        return (found, ExtractionPath::Salvaged);
    }
    (linewise(text, max), ExtractionPath::Lines)
}

/// Removes `<think>…</think>` / `<thinking>…</thinking>` blocks (Qwen-style
/// reasoning leaked into the answer text, S14d). An unclosed opening tag
/// drops the rest of the reply – that text is reasoning, not suggestions.
pub fn strip_think_blocks(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let bytes = text.as_bytes();
    let mut cursor = 0usize;
    loop {
        match find_tag(bytes, cursor) {
            Some((start, tag_end, closing)) => {
                out.push_str(&text[cursor..start]);
                if closing {
                    cursor = tag_end;
                    continue;
                }
                match find_close_tag(bytes, tag_end) {
                    Some(end) => cursor = end,
                    None => break,
                }
            }
            None => {
                out.push_str(&text[cursor..]);
                break;
            }
        }
    }
    out
}

/// Whether a `think`/`thinking` tag name starts at `name_start`.
fn tag_name_at(bytes: &[u8], name_start: usize) -> bool {
    for tag in [&b"think"[..], &b"thinking"[..]] {
        let end = name_start + tag.len();
        if end <= bytes.len() && bytes[name_start..end].eq_ignore_ascii_case(tag) {
            let after = bytes.get(end).copied();
            if matches!(
                after,
                None | Some(b'>') | Some(b' ') | Some(b'\t') | Some(b'\n')
            ) {
                return true;
            }
        }
    }
    false
}

/// Next `<think…>`/`<thinking…>` tag at or after `from`:
/// `(start of '<', index after '>', is closing tag)`.
fn find_tag(bytes: &[u8], from: usize) -> Option<(usize, usize, bool)> {
    let mut i = from;
    while i < bytes.len() {
        if bytes[i] == b'<' {
            let closing = bytes.get(i + 1) == Some(&b'/');
            let name_start = i + if closing { 2 } else { 1 };
            if tag_name_at(bytes, name_start) {
                return bytes[i..]
                    .iter()
                    .position(|b| *b == b'>')
                    .map(|pos| (i, i + pos + 1, closing));
            }
        }
        i += 1;
    }
    None
}

fn find_close_tag(bytes: &[u8], from: usize) -> Option<usize> {
    let mut i = from;
    while i + 1 < bytes.len() {
        if bytes[i] == b'<' && bytes[i + 1] == b'/' && tag_name_at(bytes, i + 2) {
            return bytes[i..]
                .iter()
                .position(|b| *b == b'>')
                .map(|pos| i + pos + 1);
        }
        i += 1;
    }
    None
}

/// Salvages complete suggestion strings from JSON truncated at the output
/// limit (e.g. `{"suggestions": ["ok", "cut of…`).
fn salvage_truncated(text: &str, max: usize) -> Option<Vec<String>> {
    let marker = "\"suggestions\"";
    let start = text.find(marker)?;
    let bracket = text[start + marker.len()..].find('[')? + start + marker.len();
    let bytes = text.as_bytes();
    let mut items = Vec::new();
    let mut i = bracket + 1;
    while i < bytes.len() && items.len() < max {
        match bytes[i] {
            b'"' => match read_json_string(bytes, i) {
                Some((value, next)) => {
                    items.push(value);
                    i = next;
                }
                // Cut-off string at the output limit: keep what we have.
                None => break,
            },
            b']' => break,
            _ => i += 1,
        }
    }
    let cleaned = clean(items, max);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

/// Reads one JSON string at `start` (the opening quote); `None` when the
/// string is cut off before its closing quote.
fn read_json_string(bytes: &[u8], start: usize) -> Option<(String, usize)> {
    let mut raw: Vec<u8> = Vec::new();
    let mut i = start + 1;
    while i < bytes.len() {
        match bytes[i] {
            b'\\' => {
                raw.push(bytes[i]);
                if i + 1 < bytes.len() {
                    raw.push(bytes[i + 1]);
                    i += 2;
                } else {
                    return None;
                }
            }
            b'"' => {
                let mut framed = vec![b'"'];
                framed.extend_from_slice(&raw);
                framed.push(b'"');
                let value: String = serde_json::from_slice(&framed).ok()?;
                return Some((value, i + 1));
            }
            byte => {
                raw.push(byte);
                i += 1;
            }
        }
    }
    None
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
    fn think_blocks_are_removed_before_extraction() {
        let text = "<think>Ich denke nach…</think>\n{\"suggestions\": [\"A\"]}";
        assert_eq!(extract_suggestions(text, 5), ["A"]);
        let unclosed = "<think>Reasoning ohne Ende";
        assert!(extract_suggestions(unclosed, 5).is_empty());
        let with_prose = "Vorher <thinking>geheim</thinking> nachher\nZeile eins";
        assert_eq!(
            extract_suggestions(with_prose, 5),
            ["Vorher  nachher", "Zeile eins"]
        );
    }

    #[test]
    fn truncated_json_salvages_complete_strings() {
        let text = r#"{"suggestions": ["Erste Zeile", "Zweite Zeile", "dritte ist abgeschnit"#;
        let (found, path) = extract_suggestions_report(text, 5);
        assert_eq!(path, ExtractionPath::Salvaged);
        assert_eq!(found, ["Erste Zeile", "Zweite Zeile"]);
    }

    #[test]
    fn caps_count_dedupes_and_rejects_empty() {
        let text = r#"{"suggestions": ["a", "a", "b", "c"]}"#;
        assert_eq!(extract_suggestions(text, 2), ["a", "b"]);
        assert!(extract_suggestions("   ", 5).is_empty());
        assert!(extract_suggestions("{}", 0).is_empty());
    }
}
