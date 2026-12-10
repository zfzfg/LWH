//! Hyphenation for display („Re·gen·bo·gen“) with Liang's algorithm over the
//! hyph-utf8 patterns (plan S10; MIT / permissive, see THIRD_PARTY_NOTICES).

use std::collections::HashMap;
use std::sync::OnceLock;

use super::lexicon::{HYPH_DE, HYPH_EN, HYPH_EN_EXCEPTIONS};
use crate::project::SongLanguage;

struct Patterns {
    /// Letters of a pattern → inter-letter priorities (len = letters + 1).
    table: HashMap<String, Vec<u8>>,
    max_len: usize,
    exceptions: HashMap<String, Vec<usize>>,
}

fn parse(patterns: &str, exceptions: &str) -> Patterns {
    let mut table = HashMap::new();
    let mut max_len = 0;
    for pattern in patterns.split_whitespace() {
        let mut letters = String::new();
        let mut values = vec![0u8];
        for c in pattern.chars() {
            if let Some(d) = c.to_digit(10) {
                if let Some(last) = values.last_mut() {
                    *last = u8::try_from(d).unwrap_or(0);
                }
            } else {
                letters.push(c);
                values.push(0);
            }
        }
        max_len = max_len.max(letters.chars().count());
        table.insert(letters, values);
    }
    let exceptions = exceptions
        .split_whitespace()
        .map(|e| {
            let mut breaks = Vec::new();
            let mut word = String::new();
            for c in e.chars() {
                if c == '-' {
                    breaks.push(word.chars().count());
                } else {
                    word.push(c);
                }
            }
            (word, breaks)
        })
        .collect();
    Patterns {
        table,
        max_len,
        exceptions,
    }
}

fn patterns(language: SongLanguage) -> &'static Patterns {
    static EN: OnceLock<Patterns> = OnceLock::new();
    static DE: OnceLock<Patterns> = OnceLock::new();
    match language {
        SongLanguage::En => EN.get_or_init(|| parse(HYPH_EN, HYPH_EN_EXCEPTIONS)),
        SongLanguage::De => DE.get_or_init(|| parse(HYPH_DE, "")),
    }
}

/// Break positions (char indices, each a start of a new part) of a lowercase
/// word with at least `left`/`right` letters at the edges.
pub fn break_points(language: SongLanguage, word: &str, left: usize, right: usize) -> Vec<usize> {
    let p = patterns(language);
    if let Some(breaks) = p.exceptions.get(word) {
        return breaks.clone();
    }
    let dotted: Vec<char> = std::iter::once('.')
        .chain(word.chars())
        .chain(std::iter::once('.'))
        .collect();
    let n = dotted.len();
    let mut points = vec![0u8; n + 1];
    for start in 0..n {
        let mut key = String::new();
        for &c in &dotted[start..n.min(start + p.max_len)] {
            key.push(c);
            if let Some(values) = p.table.get(&key) {
                for (k, &v) in values.iter().enumerate() {
                    let slot = &mut points[start + k];
                    *slot = (*slot).max(v);
                }
            }
        }
    }
    let letters = word.chars().count();
    // points[i + 1] is the priority between letter i-1 and i of the word.
    (left.max(1)..=letters.saturating_sub(right.max(1)))
        .filter(|&i| points.get(i + 1).is_some_and(|v| v % 2 == 1))
        .collect()
}

/// Splits `word` (any case) into display parts.
///
/// `expected` is the phonetic syllable count: the standard minimum edge
/// lengths are tried first, then single-letter edges if that matches the
/// count better („O·ze·an“).
pub fn hyphenate(language: SongLanguage, word: &str, expected: usize) -> Vec<String> {
    let lower: String = word.chars().flat_map(char::to_lowercase).collect();
    if lower.chars().count() != word.chars().count() {
        return vec![word.to_owned()];
    }
    let (left, right) = match language {
        SongLanguage::De => (2, 2),
        SongLanguage::En => (2, 3),
    };
    let mut breaks = break_points(language, &lower, left, right);
    if breaks.len() + 1 < expected {
        let loose = break_points(language, &lower, 1, 1);
        let target = expected.saturating_sub(1);
        if loose.len().abs_diff(target) < breaks.len().abs_diff(target) {
            breaks = loose;
        }
    }
    let chars: Vec<char> = word.chars().collect();
    let mut parts = Vec::with_capacity(breaks.len() + 1);
    let mut from = 0usize;
    for b in breaks.into_iter().chain(std::iter::once(chars.len())) {
        if b > from {
            parts.push(chars[from..b].iter().collect());
            from = b;
        }
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    fn joined(language: SongLanguage, word: &str, expected: usize) -> String {
        hyphenate(language, word, expected).join("·")
    }

    #[test]
    fn german_and_english_patterns() {
        assert_eq!(joined(SongLanguage::De, "Regenbogen", 4), "Re·gen·bo·gen");
        assert_eq!(joined(SongLanguage::De, "Bahnsteig", 2), "Bahn·steig");
        assert_eq!(joined(SongLanguage::De, "Fenster", 2), "Fens·ter");
        assert_eq!(joined(SongLanguage::En, "hyphenation", 4), "hy·phen·ation");
        assert_eq!(joined(SongLanguage::En, "table", 2), "ta·ble");
        assert_eq!(joined(SongLanguage::En, "rhyme", 1), "rhyme");
    }
}
