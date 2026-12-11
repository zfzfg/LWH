//! Lyric tokenization for the phonetics engine (plan S10).
//!
//! Words are runs of letters (with inner apostrophes: „hab's“, „don't“);
//! known elisions keep their leading apostrophe („'cause“, „'n“), dropped
//! endings keep the trailing one („rollin'“, „nich'“). Digit runs are numbers,
//! hyphens split words („Über-Mut“), and everything inside parentheses is an
//! ad-lib („(yeah)“). Offsets are UTF-16 code units.

use crate::project::SongLanguage;

/// Kind of a token.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    /// A word (letters, inner apostrophes).
    Word,
    /// A run of ASCII digits, spoken as number words.
    Number,
}

/// A token of a lyric line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Token<'a> {
    /// Token text as written (including kept apostrophes).
    pub text: &'a str,
    /// Start offset in UTF-16 code units.
    pub start: u32,
    /// End offset in UTF-16 code units (exclusive).
    pub end: u32,
    /// Word or number.
    pub kind: TokenKind,
    /// Inside parentheses: an ad-lib.
    pub adlib: bool,
}

/// Elisions whose leading apostrophe belongs to the word (lowercase, without it).
const LEADING_ELISIONS: &[&str] = &[
    "cause", "cuz", "em", "til", "bout", "round", "fore", "tis", "twas", "kay", "nuff", "sup", "n",
    "s", "ne", "nen", "nem", "ner",
];

fn is_apostrophe(c: char) -> bool {
    matches!(c, '\'' | '\u{2019}' | '\u{2018}' | '`')
}

/// Combining marks (accents, tones) continue a word: in NFD text an
/// accented letter is a base letter plus marks („cafe\u{301}“), so a mark
/// between letters must not split the word. A token never starts with one.
pub(crate) fn is_combining_mark(c: char) -> bool {
    matches!(
        c,
        '\u{0300}'..='\u{036f}'
            | '\u{0483}'..='\u{0489}'
            | '\u{1ab0}'..='\u{1aff}'
            | '\u{1dc0}'..='\u{1dff}'
            | '\u{20d0}'..='\u{20ff}'
            | '\u{fe20}'..='\u{fe2f}'
    )
}

fn is_word_char(c: char) -> bool {
    c.is_alphabetic() || c.is_ascii_digit() || is_combining_mark(c)
}

/// Tokenizes `line` for `language`.
pub fn tokenize(language: SongLanguage, line: &str) -> Vec<Token<'_>> {
    let chars: Vec<(usize, char)> = line.char_indices().collect();
    let utf16_at: Vec<u32> = chars
        .iter()
        .scan(0u32, |acc, &(_, c)| {
            let at = *acc;
            *acc += c.len_utf16() as u32;
            Some(at)
        })
        .collect();
    let total_utf16: u32 = line.encode_utf16().count() as u32;
    let byte_at = |i: usize| chars.get(i).map_or(line.len(), |&(b, _)| b);
    let utf16 = |i: usize| utf16_at.get(i).copied().unwrap_or(total_utf16);

    let mut tokens = Vec::new();
    let mut depth = 0u32;
    let mut i = 0usize;
    while i < chars.len() {
        let c = chars[i].1;
        if c == '(' {
            depth += 1;
            i += 1;
            continue;
        }
        if c == ')' {
            depth = depth.saturating_sub(1);
            i += 1;
            continue;
        }
        let digit = c.is_ascii_digit();
        let starts_word = c.is_alphabetic() || digit;
        // Leading apostrophe of a known elision ('cause, 'n).
        let mut start = i;
        if is_apostrophe(c) && chars.get(i + 1).is_some_and(|&(_, n)| n.is_alphabetic()) {
            let prev_is_word = i > 0 && is_word_char(chars[i - 1].1);
            let mut j = i + 1;
            while j < chars.len() && chars[j].1.is_alphabetic() {
                j += 1;
            }
            let word = line[byte_at(i + 1)..byte_at(j)].to_lowercase();
            if !prev_is_word && LEADING_ELISIONS.contains(&word.as_str()) {
                start = i;
                i += 1;
            } else {
                i += 1;
                continue;
            }
        } else if !starts_word {
            i += 1;
            continue;
        }
        let number = chars[i].1.is_ascii_digit();
        let mut end = i;
        while end < chars.len() {
            let ch = chars[end].1;
            let same = if number {
                ch.is_ascii_digit()
            } else {
                ch.is_alphabetic() || is_combining_mark(ch)
            };
            if same {
                end += 1;
            } else if !number
                && is_apostrophe(ch)
                && chars.get(end + 1).is_some_and(|&(_, n)| n.is_alphabetic())
            {
                end += 2;
            } else {
                break;
            }
        }
        // Trailing apostrophe of a dropped ending (rollin', nich', hab').
        if !number && end < chars.len() && is_apostrophe(chars[end].1) {
            let next_is_word = chars.get(end + 1).is_some_and(|&(_, n)| is_word_char(n));
            let text = line[byte_at(start)..byte_at(end)].to_lowercase();
            let keeps = match language {
                SongLanguage::En => text.ends_with("in") && text.chars().count() > 2,
                SongLanguage::De => true,
            };
            if keeps && !next_is_word {
                end += 1;
            }
        }
        tokens.push(Token {
            text: &line[byte_at(start)..byte_at(end)],
            start: utf16(start),
            end: utf16(end),
            kind: if number {
                TokenKind::Number
            } else {
                TokenKind::Word
            },
            adlib: depth > 0,
        });
        i = end;
    }
    tokens
}

/// The lookup form of a word: lowercase, typographic apostrophes as `'`.
pub fn normalize_word(word: &str) -> String {
    word.chars()
        .map(|c| if is_apostrophe(c) { '\'' } else { c })
        .flat_map(char::to_lowercase)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(language: SongLanguage, line: &str) -> Vec<String> {
        tokenize(language, line)
            .iter()
            .map(|t| {
                let mut s = t.text.to_owned();
                if t.adlib {
                    s = format!("({s})");
                }
                if t.kind == TokenKind::Number {
                    s = format!("#{s}");
                }
                s
            })
            .collect()
    }

    #[test]
    fn contractions_and_elisions() {
        assert_eq!(
            texts(SongLanguage::En, "'cause I'm gonna be rollin' 'til dawn"),
            ["'cause", "I'm", "gonna", "be", "rollin'", "'til", "dawn"]
        );
        assert_eq!(
            texts(SongLanguage::De, "hab's nich' gesagt, wie 'n Kind"),
            ["hab's", "nich'", "gesagt", "wie", "'n", "Kind"]
        );
        // A quoted word keeps no apostrophes in English.
        assert_eq!(
            texts(SongLanguage::En, "say 'hello' now"),
            ["say", "hello", "now"]
        );
    }

    #[test]
    fn hyphens_numbers_and_adlibs() {
        assert_eq!(
            texts(SongLanguage::De, "Über-Mut 24/7 (yeah, ja) los"),
            ["Über", "Mut", "#24", "#7", "(yeah)", "(ja)", "los"]
        );
        assert_eq!(texts(SongLanguage::En, "x2"), ["x", "#2"]);
    }

    #[test]
    fn combining_marks_do_not_split_words() {
        // NFD „résumé“: base letters plus combining accents must stay one
        // word (with correct UTF-16 offsets), and a leading mark starts none.
        let line = "re\u{301}sume\u{301} cafe\u{301}";
        let tokens = tokenize(SongLanguage::En, line);
        let texts: Vec<&str> = tokens.iter().map(|t| t.text).collect();
        assert_eq!(texts, ["re\u{301}sume\u{301}", "cafe\u{301}"]);
        let utf16: Vec<u16> = line.encode_utf16().collect();
        for t in &tokens {
            let slice = String::from_utf16(&utf16[t.start as usize..t.end as usize]).unwrap();
            assert_eq!(slice, t.text);
        }
        let texts: Vec<&str> = tokenize(SongLanguage::En, "\u{301}abc")
            .iter()
            .map(|t| t.text)
            .collect();
        assert_eq!(texts, ["abc"]);
    }

    #[test]
    fn offsets_are_utf16() {
        let line = "😀 Über (yeah)";
        let tokens = tokenize(SongLanguage::De, line);
        let utf16: Vec<u16> = line.encode_utf16().collect();
        assert_eq!((tokens[0].start, tokens[0].end), (3, 7));
        for t in &tokens {
            let slice = String::from_utf16(&utf16[t.start as usize..t.end as usize]).unwrap();
            assert_eq!(slice, t.text);
        }
        assert_eq!(normalize_word("Don’t"), "don't");
    }
}
