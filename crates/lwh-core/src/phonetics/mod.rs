//! Tokenizing, grapheme-to-phoneme conversion, lexica, syllables and rhymes (plan D15).
//!
//! S07 shipped the syllable basics: the [`PhoneticBackend`] trait, the
//! line/word result types the editor gutter consumes and a heuristic backend
//! (kept as the reference of the browser demo's TypeScript port). S10 adds the
//! offline engine ([`PhoneticEngine`], global via [`engine()`]): CMUdict for
//! English, rule-based G2P plus a hand-written lexicon for German, a user
//! dictionary, Liang hyphenation for display and rhyme keys/scores
//! ([`rhyme_score`]). S11 builds the rhyme highlighting on top.

pub mod de;
pub mod en;
mod engine;
mod heuristic;
pub mod hyphenate;
pub mod inventory;
pub mod lexicon;
pub mod numbers;
pub mod rhyme;
pub mod rhyme_analysis;
pub mod syllabify;
pub mod synonyms;
pub mod tokenize;

use serde::{Deserialize, Serialize};

use crate::project::SongLanguage;

pub use engine::{
    MAX_RHYME_LIMIT, MAX_WORD_LEN, PhoneticEngine, PhoneticSource, PhoneticSyllable,
    RhymeCandidate, RhymeQuery, UserLexiconEntry, WordPhonetics, engine, load_user_lexicon,
    remove_user_entry, save_user_lexicon, upsert_user_entry, validate_user_entry,
};
pub use heuristic::{HeuristicBackend, count_word_syllables, tokenize_words};
pub use inventory::Stress;
pub use rhyme::{RhymeKind, RhymeScore, rhyme_score};
pub use rhyme_analysis::{
    LineRhymeInfo, RhymeGroupInfo, RhymeRole, RhymeSpan, SectionRhymeAnalysis, VowelSpan,
};
pub use synonyms::SynonymIndex;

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
    /// The word is an ad-lib (inside parentheses); flow counts may skip it.
    pub adlib: bool,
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
                adlib: false,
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
