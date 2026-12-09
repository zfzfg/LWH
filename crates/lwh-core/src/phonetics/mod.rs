//! Tokenizing, grapheme-to-phoneme conversion, lexica, syllables and rhymes (plan D15).
//!
//! S07 ships the syllable basics: a [`PhoneticBackend`] trait, the line/word
//! result types the editor gutter consumes, and a heuristic backend (vowel
//! groups plus a few language rules for German and English). S10 adds the
//! lexicon-based engine behind the same trait and the same IPC signature, so
//! the frontend does not change; S11 adds rhymes.

mod heuristic;

use serde::{Deserialize, Serialize};

use crate::project::SongLanguage;

pub use heuristic::{HeuristicBackend, count_word_syllables, tokenize_words};

/// Most lines a single analysis request may carry (guards the IPC boundary).
pub const MAX_LINES_PER_REQUEST: usize = 10_000;

/// Syllable information of one word inside a line.
///
/// Offsets are UTF-16 code units, so the frontend can slice JavaScript strings
/// (and CodeMirror positions) directly with them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct WordSyllables {
    /// Start offset of the word in the line (UTF-16 code units, inclusive).
    pub start: u32,
    /// End offset of the word in the line (UTF-16 code units, exclusive).
    pub end: u32,
    /// Number of syllables of the word (≥ 1).
    pub syllables: u32,
}

/// Phonetic summary of one lyric line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LinePhonetics {
    /// Total syllables of the line (sum over `words`).
    pub syllables: u32,
    /// Words in reading order with their syllable counts.
    pub words: Vec<WordSyllables>,
}

/// A source of word phonetics for a song language (plan S07 → S10).
pub trait PhoneticBackend {
    /// Syllable count of a single word token (≥ 1 for any token with letters or digits).
    fn word_syllables(&self, language: SongLanguage, word: &str) -> u32;

    /// Analyses one line: tokenizes it and counts syllables per word.
    fn analyze_line(&self, language: SongLanguage, line: &str) -> LinePhonetics {
        let words: Vec<WordSyllables> = tokenize_words(line)
            .into_iter()
            .map(|token| WordSyllables {
                start: token.start,
                end: token.end,
                syllables: self.word_syllables(language, token.text),
            })
            .collect();
        LinePhonetics {
            syllables: words.iter().map(|w| w.syllables).sum(),
            words,
        }
    }

    /// Analyses a batch of lines in order.
    fn analyze_lines(&self, language: SongLanguage, lines: &[String]) -> Vec<LinePhonetics> {
        lines
            .iter()
            .map(|line| self.analyze_line(language, line))
            .collect()
    }
}
