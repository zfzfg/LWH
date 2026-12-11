//! Heuristic syllable counting (plan S07): vowel groups plus a few rules per
//! language. Deliberately simple and fast – S10 replaces it with lexica and a
//! real grapheme-to-phoneme conversion behind the same [`PhoneticBackend`].
//!
//! The TypeScript port in `src/lib/phonetics/heuristic-syllables.ts` (used by
//! the browser demo) must stay equivalent; both are tested against
//! `tests/fixtures/syllables.json`.

use super::PhoneticBackend;
use super::tokenize::is_combining_mark;
use crate::project::SongLanguage;

/// Heuristic backend: no data files, works for any word.
#[derive(Debug, Clone, Copy, Default)]
pub struct HeuristicBackend;

impl PhoneticBackend for HeuristicBackend {
    fn word_syllables(&self, language: SongLanguage, word: &str) -> u32 {
        count_word_syllables(language, word)
    }
}

/// A word token of a line with UTF-16 offsets.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WordToken<'a> {
    /// The token text (letters, digits and inner apostrophes).
    pub text: &'a str,
    /// Start offset in UTF-16 code units.
    pub start: u32,
    /// End offset in UTF-16 code units (exclusive).
    pub end: u32,
}

fn is_apostrophe(c: char) -> bool {
    matches!(c, '\'' | '\u{2019}' | '\u{2018}' | '`')
}

/// Splits a line into word tokens: runs of letters/digits, joined across an
/// apostrophe between two of them („hab's“, „don't“). Everything else
/// (spaces, punctuation, hyphens, brackets) separates words.
pub fn tokenize_words(line: &str) -> Vec<WordToken<'_>> {
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    let mut tokens = Vec::new();
    let mut utf16 = 0u32;
    let mut current: Option<(usize, u32)> = None;
    for (i, &(byte, c)) in chars.iter().enumerate() {
        let joins = c.is_alphanumeric()
            || (is_combining_mark(c) && current.is_some())
            || (is_apostrophe(c)
                && current.is_some()
                && chars.get(i + 1).is_some_and(|&(_, n)| n.is_alphanumeric()));
        if joins {
            if current.is_none() {
                current = Some((byte, utf16));
            }
        } else if let Some((start_byte, start_utf16)) = current.take() {
            tokens.push(WordToken {
                text: &line[start_byte..byte],
                start: start_utf16,
                end: utf16,
            });
        }
        utf16 += c.len_utf16() as u32;
    }
    if let Some((start_byte, start_utf16)) = current {
        tokens.push(WordToken {
            text: &line[start_byte..],
            start: start_utf16,
            end: utf16,
        });
    }
    tokens
}

/// Syllables of one word token in `language` (≥ 1 for letters or digits, 0 otherwise).
pub fn count_word_syllables(language: SongLanguage, word: &str) -> u32 {
    let letters: Vec<char> = word
        .chars()
        .filter(|c| c.is_alphabetic())
        .flat_map(char::to_lowercase)
        .collect();
    if letters.is_empty() {
        // Numbers: roughly one syllable per digit until S10 spells them out.
        let digits = word.chars().filter(char::is_ascii_digit).count() as u32;
        return digits;
    }
    let count = match language {
        SongLanguage::De => german(&letters),
        SongLanguage::En => english(&letters),
    };
    count.max(1)
}

fn is_vowel_de(c: char) -> bool {
    matches!(
        c,
        'a' | 'e' | 'i' | 'o' | 'u' | 'ä' | 'ö' | 'ü' | 'y' | 'á' | 'à' | 'é' | 'è' | 'ê'
    )
}

fn is_vowel_en(c: char) -> bool {
    matches!(c, 'a' | 'e' | 'i' | 'o' | 'u' | 'y' | 'é' | 'è' | 'ê')
}

/// Vowel groups as `(start, end)` index ranges; `u` after `q` is a consonant.
fn vowel_groups(w: &[char], is_vowel: fn(char) -> bool) -> Vec<(usize, usize)> {
    let mut groups = Vec::new();
    let mut start: Option<usize> = None;
    for (i, &c) in w.iter().enumerate() {
        let vowel = is_vowel(c) && !(c == 'u' && i > 0 && w[i - 1] == 'q');
        match (vowel, start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                groups.push((s, i));
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        groups.push((s, w.len()));
    }
    groups
}

/// German: every vowel is a nucleus, except diphthongs and long digraphs.
fn german(w: &[char]) -> u32 {
    const ONE_NUCLEUS: [[char; 2]; 11] = [
        ['e', 'i'],
        ['a', 'i'],
        ['a', 'u'],
        ['e', 'u'],
        ['ä', 'u'],
        ['i', 'e'],
        ['a', 'a'],
        ['e', 'e'],
        ['o', 'o'],
        ['e', 'y'],
        ['a', 'y'],
    ];
    let mut count = 0u32;
    for (start, end) in vowel_groups(w, is_vowel_de) {
        let group = &w[start..end];
        let mut i = 0;
        while i < group.len() {
            let pair = group.get(i..i + 2);
            let merged = pair.is_some_and(|p| ONE_NUCLEUS.iter().any(|d| d[..] == *p));
            // Latin -ie/-ien after l is two syllables: Fa·mi·li·e, I·ta·li·en.
            let at_word_end = end == w.len() || (end + 1 == w.len() && w[end] == 'n');
            let latin_ie = pair == Some(&['i', 'e'][..])
                && i == 0
                && group.len() == 2
                && start > 0
                && w[start - 1] == 'l'
                && at_word_end;
            // Mu·se·um, Ko·los·se·um: "eu" before a final m is a hiatus.
            let hiatus_eum = pair == Some(&['e', 'u'][..]) && end + 1 == w.len() && w[end] == 'm';
            if merged && !latin_ie && !hiatus_eum {
                i += 2;
            } else {
                i += 1;
            }
            count += 1;
        }
    }
    count
}

/// English: vowel groups, minus silent endings, plus common hiatus pairs.
fn english(w: &[char]) -> u32 {
    let groups = vowel_groups(w, is_vowel_en);
    // A leading y is a consonant ("you", "yeah").
    let mut count = groups
        .iter()
        .filter(|&&(s, e)| !(s == 0 && e == 1 && w[0] == 'y' && w.len() > 1))
        .count() as i64;
    if w.len() <= 3 {
        return count.max(1) as u32;
    }
    let n = w.len();
    let before = |k: usize| -> Option<char> { n.checked_sub(k + 1).map(|i| w[i]) };
    let is_cons = |c: Option<char>| c.is_some_and(|c| !is_vowel_en(c));
    // Hiatus inside a group: ra·di·o, li·on, ac·tu·al (not -tion, -cial, -geous).
    for &(s, e) in &groups {
        for i in s..e.saturating_sub(1) {
            let pair = [w[i], w[i + 1]];
            let hiatus = matches!(
                pair,
                ['i', 'a'] | ['i', 'o'] | ['i', 'u'] | ['u', 'a'] | ['u', 'o']
            );
            let prev = i.checked_sub(1).map(|p| w[p]);
            // -tion, -sion, -cial, -gion glide; ac·tu·al, u·su·al do not.
            let palatal = pair[0] == 'i' && matches!(prev, Some('t' | 's' | 'c' | 'x' | 'g'));
            if hiatus && !palatal {
                count += 1;
            }
        }
    }
    let last = w[n - 1];
    if last == 'e' {
        let consonant_le = before(1) == Some('l') && is_cons(before(2));
        if is_cons(before(1)) && !consonant_le {
            count -= 1; // silent e: make, time
        }
    } else if last == 's' && before(1) == Some('e') {
        let sibilant = matches!(before(2), Some('s' | 'x' | 'z' | 'c' | 'g'))
            || (before(2) == Some('h') && matches!(before(3), Some('s' | 'c')));
        if is_cons(before(2)) && !sibilant && !(before(2) == Some('l') && is_cons(before(3))) {
            count -= 1; // makes, times (not boxes, tables)
        }
    } else if last == 'd'
        && before(1) == Some('e')
        && is_cons(before(2))
        && !matches!(before(2), Some('t' | 'd'))
    {
        count -= 1; // walked (not wanted, ended)
    }
    count.max(1) as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonetics::{LinePhonetics, PhoneticBackend, WordSyllables};
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct Case {
        lang: SongLanguage,
        word: String,
        syllables: u32,
    }

    /// Shared with the TypeScript port (`heuristic-syllables.test.ts`).
    const CASES: &str = include_str!("../../tests/fixtures/syllables.json");

    #[test]
    fn shared_fixture_counts_match() {
        let cases: Vec<Case> = serde_json::from_str(CASES).unwrap();
        assert!(cases.len() >= 60, "fixture too small");
        let failures: Vec<String> = cases
            .iter()
            .filter_map(|c| {
                let got = count_word_syllables(c.lang, &c.word);
                (got != c.syllables).then(|| format!("{} ({got} ≠ {})", c.word, c.syllables))
            })
            .collect();
        assert!(failures.is_empty(), "mismatches: {failures:?}");
    }

    #[test]
    fn tokenizer_uses_utf16_offsets_and_inner_apostrophes() {
        let line = "Hab's 😀 Über-Mut, don't stop (yeah)";
        let tokens = tokenize_words(line);
        let texts: Vec<&str> = tokens.iter().map(|t| t.text).collect();
        assert_eq!(texts, ["Hab's", "Über", "Mut", "don't", "stop", "yeah"]);
        // The emoji is two UTF-16 units: "Über" starts at 6 + 2 + 1 = 9.
        assert_eq!((tokens[1].start, tokens[1].end), (9, 13));
        let utf16: Vec<u16> = line.encode_utf16().collect();
        for t in &tokens {
            let slice = String::from_utf16(&utf16[t.start as usize..t.end as usize]).unwrap();
            assert_eq!(slice, t.text);
        }
    }

    #[test]
    fn leading_and_trailing_apostrophes_are_separators() {
        let texts: Vec<&str> = tokenize_words("'cause rollin' in")
            .iter()
            .map(|t| t.text)
            .collect();
        assert_eq!(texts, ["cause", "rollin", "in"]);
    }

    #[test]
    fn numbers_count_digits_and_punctuation_counts_nothing() {
        assert_eq!(count_word_syllables(SongLanguage::En, "24"), 2);
        assert_eq!(count_word_syllables(SongLanguage::De, "…"), 0);
    }

    #[test]
    fn combining_marks_join_the_word() {
        // NFD text: a combining accent must not split the token.
        let texts: Vec<&str> = tokenize_words("re\u{301}sume\u{301}")
            .iter()
            .map(|t| t.text)
            .collect();
        assert_eq!(texts, ["re\u{301}sume\u{301}"]);
        let texts: Vec<&str> = tokenize_words("\u{301}abc")
            .iter()
            .map(|t| t.text)
            .collect();
        assert_eq!(texts, ["abc"]);
    }

    #[test]
    fn analyze_line_sums_words() {
        let result = HeuristicBackend.analyze_line(SongLanguage::De, "Neonlicht im Regen");
        assert_eq!(
            result,
            LinePhonetics {
                syllables: 6,
                words: vec![
                    WordSyllables {
                        start: 0,
                        end: 9,
                        syllables: 3,
                        adlib: false
                    },
                    WordSyllables {
                        start: 10,
                        end: 12,
                        syllables: 1,
                        adlib: false
                    },
                    WordSyllables {
                        start: 13,
                        end: 18,
                        syllables: 2,
                        adlib: false
                    },
                ],
            }
        );
        assert_eq!(
            HeuristicBackend
                .analyze_line(SongLanguage::En, "")
                .syllables,
            0
        );
    }
}
