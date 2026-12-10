//! The lexicon-based phonetics engine (plan S10): user dictionary → lexicon
//! (CMUdict / LWH German lexicon) → rules, with an LRU cache per
//! (language, word), plus word details and rhyme search.

use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock, PoisonError, RwLock};

use lru::LruCache;
use serde::{Deserialize, Serialize};

use super::hyphenate::hyphenate;
use super::inventory::{Pron, Stress, VowelClass, parse_ipa};
use super::lexicon::{cmu_contains, cmu_lookup, frequency_rank, frequency_words};
use super::numbers::number_words;
use super::rhyme::{RhymeKind, perfect_key, rhyme_score, vowel_pattern};
use super::syllabify::syllabify;
use super::synonyms::{SynonymIndex, embedded_english};
use super::tokenize::{TokenKind, normalize_word, tokenize};
use super::{LinePhonetics, PhoneticBackend, WordSyllables, de, en};
use crate::error::{Error, Result};
use crate::project::SongLanguage;

/// Cached words per engine.
const CACHE_CAPACITY: usize = 20_000;
/// Most rhyme candidates one query may return.
pub const MAX_RHYME_LIMIT: u32 = 500;
/// Longest word the engine analyses (guards the IPC boundary).
pub const MAX_WORD_LEN: usize = 64;

/// Where a pronunciation came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum PhoneticSource {
    /// CMUdict or the LWH German lexicon.
    Lexicon,
    /// Grapheme-to-phoneme rules.
    Rules,
    /// The user dictionary.
    User,
}

/// One syllable of a word.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PhoneticSyllable {
    /// IPA phonemes of the syllable.
    pub phonemes: Vec<String>,
    /// Stress of the syllable.
    pub stress: Stress,
}

/// Full phonetic description of a word (`phonetics_word`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct WordPhonetics {
    /// The word as asked.
    pub word: String,
    /// IPA phonemes.
    pub phonemes: Vec<String>,
    /// Syllables with stress.
    pub syllables: Vec<PhoneticSyllable>,
    /// Syllable count used for flow (may differ from `syllables` for user entries).
    pub syllable_count: u32,
    /// Where the pronunciation came from.
    pub source: PhoneticSource,
    /// IPA transcription with dots and stress marks („ˈreː.ɡən“).
    pub ipa: String,
    /// Display hyphenation („Re“, „gen“).
    pub hyphenation: Vec<String>,
    /// Perfect-rhyme key: IPA from the last stressed vowel on.
    pub rhyme_key: String,
    /// Vowel class per syllable (assonance pattern).
    pub vowels: Vec<String>,
}

/// An entry of the user dictionary: a pronunciation and/or a syllable count.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UserLexiconEntry {
    /// The word (matched case-insensitively).
    pub word: String,
    /// IPA pronunciation (`ˈ` or `'` for stress, `.` between syllables).
    #[cfg_attr(feature = "specta", specta(optional))]
    pub ipa: Option<String>,
    /// Syllable count override.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub syllables: Option<u32>,
}

/// Options of a rhyme search.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RhymeQuery {
    /// Kinds to include (empty = perfect, slant and assonance).
    pub kinds: Vec<RhymeKind>,
    /// Only candidates with this many syllables.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub syllables: Option<u32>,
    /// Most results (default 50, at most [`MAX_RHYME_LIMIT`]).
    #[cfg_attr(feature = "specta", specta(optional))]
    pub limit: Option<u32>,
}

/// One rhyme suggestion.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RhymeCandidate {
    /// The candidate word (lowercase, as in the word list).
    pub word: String,
    /// Kind of rhyme with the query.
    pub kind: RhymeKind,
    /// Rhyme strength 0…1.
    pub score: f32,
    /// Ranking value within a kind: score weighted by word frequency
    /// (results are ordered perfect → slant → assonance, then by this value).
    pub rank_score: f32,
    /// Syllables of the candidate.
    pub syllables: u32,
    /// Trailing syllables whose vowels agree with the query.
    pub matched_syllables: u32,
    /// Frequency rank (1 = most common), if known.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub frequency_rank: Option<u32>,
    /// German candidates that are nouns (display capitalized, B22/S11).
    pub capitalized: bool,
}

#[derive(Debug, Clone)]
struct WordInfo {
    pron: Option<Pron>,
    syllables: u32,
    source: PhoneticSource,
}

struct RhymeEntry {
    word: &'static str,
    pron: Pron,
    rank: u32,
}

struct RhymeIndex {
    entries: Vec<RhymeEntry>,
    by_last_vowel: HashMap<VowelClass, Vec<usize>>,
    max_rank: u32,
}

type UserMap = HashMap<String, UserLexiconEntry>;

/// The phonetics engine. Thread-safe; one global instance via [`engine`].
pub struct PhoneticEngine {
    cache: Mutex<LruCache<(SongLanguage, String), Arc<WordInfo>>>,
    user: RwLock<HashMap<SongLanguage, UserMap>>,
    rhymes_en: OnceLock<RhymeIndex>,
    rhymes_de: OnceLock<RhymeIndex>,
    /// Separate German synonym resource (LGPL data file, loaded by the app
    /// shell from the Tauri resources; `None` until loaded, S11).
    synonyms_de: RwLock<Option<Arc<SynonymIndex>>>,
}

impl std::fmt::Debug for PhoneticEngine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PhoneticEngine").finish_non_exhaustive()
    }
}

impl Default for PhoneticEngine {
    fn default() -> Self {
        Self::new()
    }
}

/// The process-wide engine (lexica load lazily on first use).
pub fn engine() -> &'static PhoneticEngine {
    static ENGINE: OnceLock<PhoneticEngine> = OnceLock::new();
    ENGINE.get_or_init(PhoneticEngine::new)
}

impl PhoneticEngine {
    /// A fresh engine with an empty user dictionary.
    pub fn new() -> Self {
        Self {
            cache: Mutex::new(LruCache::new(
                NonZeroUsize::new(CACHE_CAPACITY).unwrap_or(NonZeroUsize::MIN),
            )),
            user: RwLock::new(HashMap::new()),
            rhymes_en: OnceLock::new(),
            rhymes_de: OnceLock::new(),
            synonyms_de: RwLock::new(None),
        }
    }

    /// Loads the lexica and rhyme indexes now (call from a background thread at start-up).
    pub fn warm_up(&self) {
        let _ = cmu_contains("warm");
        let _ = self.rhyme_index(SongLanguage::En);
        let _ = self.rhyme_index(SongLanguage::De);
    }

    fn clear_cache(&self) {
        self.cache
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clear();
    }

    /// Pronunciation of a word without user entries or cache.
    fn base_pron(language: SongLanguage, word: &str) -> Option<(Pron, PhoneticSource)> {
        if !word.is_empty() && word.bytes().all(|b| b.is_ascii_digit()) {
            let mut joined = Pron::default();
            for part in number_words(language, word) {
                let (pron, _) = Self::base_pron(language, &part)?;
                joined.phones.extend(pron.phones);
                joined.stress.extend(pron.stress);
            }
            return (!joined.phones.is_empty()).then_some((joined, PhoneticSource::Rules));
        }
        let source = |lexicon: bool| {
            if lexicon {
                PhoneticSource::Lexicon
            } else {
                PhoneticSource::Rules
            }
        };
        match language {
            SongLanguage::En => en::pronounce(word).map(|(p, l)| (p, source(l))),
            SongLanguage::De => {
                let Some((pron, lexicon)) = de::pronounce(word) else {
                    // No vowel letter („skrrt“, „pssst“): one syllable around a schwa.
                    let letters: String = word.chars().filter(char::is_ascii_lowercase).collect();
                    return en::letter_to_sound(&letters).map(|p| (p, PhoneticSource::Rules));
                };
                // Denglisch: an English word that German text uses as is
                // (in CMUdict and common in English, unknown to German lists).
                if !lexicon {
                    let key = word.trim_matches('\'');
                    let english = frequency_rank(SongLanguage::En, key)
                        .is_some_and(|r| r <= 20_000)
                        && frequency_rank(SongLanguage::De, key).is_none();
                    if english && let Some(en) = cmu_lookup(key) {
                        return Some((en, PhoneticSource::Lexicon));
                    }
                }
                Some((pron, source(lexicon)))
            }
        }
    }

    fn info(&self, language: SongLanguage, word: &str) -> Arc<WordInfo> {
        let key = normalize_word(word);
        let cache_key = (language, key);
        if let Some(hit) = self
            .cache
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&cache_key)
        {
            return Arc::clone(hit);
        }
        let info = Arc::new(self.compute(language, &cache_key.1));
        self.cache
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .put(cache_key, Arc::clone(&info));
        info
    }

    fn compute(&self, language: SongLanguage, key: &str) -> WordInfo {
        let user = self
            .user
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&language)
            .and_then(|m| m.get(key.trim_matches('\'')).or_else(|| m.get(key)))
            .cloned();
        let base = Self::base_pron(language, key);
        if let Some(entry) = user {
            let pron = entry
                .ipa
                .as_deref()
                .and_then(parse_ipa)
                .or_else(|| base.as_ref().map(|(p, _)| p.clone()));
            let syllables = entry
                .syllables
                .or_else(|| pron.as_ref().map(|p| p.syllable_count() as u32))
                .unwrap_or(1);
            return WordInfo {
                pron,
                syllables,
                source: PhoneticSource::User,
            };
        }
        match base {
            Some((pron, source)) => WordInfo {
                syllables: pron.syllable_count() as u32,
                pron: Some(pron),
                source,
            },
            None => WordInfo {
                pron: None,
                syllables: 0,
                source: PhoneticSource::Rules,
            },
        }
    }

    /// Full description of one word (`None` without letters or digits).
    pub fn word(&self, language: SongLanguage, word: &str) -> Option<WordPhonetics> {
        let trimmed = word.trim();
        if trimmed.is_empty() || trimmed.chars().count() > MAX_WORD_LEN {
            return None;
        }
        let info = self.info(language, trimmed);
        let pron = info.pron.as_ref()?;
        let ranges = syllabify(language, pron);
        let mut nucleus = 0usize;
        let syllables = ranges
            .iter()
            .map(|&(s, e)| {
                let slice = &pron.phones[s..e];
                let stress = if slice.iter().any(|p| p.is_vowel()) {
                    let st = pron.stress.get(nucleus).copied().unwrap_or_default();
                    nucleus += 1;
                    st
                } else {
                    Stress::None
                };
                PhoneticSyllable {
                    phonemes: slice.iter().map(|p| p.symbol().to_owned()).collect(),
                    stress,
                }
            })
            .collect();
        let display: String = trimmed
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == '\'' || *c == '\u{2019}')
            .collect();
        let hyphenation = if display.chars().all(char::is_alphabetic) {
            hyphenate(language, &display, info.syllables as usize)
        } else {
            vec![display]
        };
        Some(WordPhonetics {
            word: trimmed.to_owned(),
            phonemes: pron.phones.iter().map(|p| p.symbol().to_owned()).collect(),
            syllables,
            syllable_count: info.syllables,
            source: info.source,
            ipa: pron.to_ipa(&ranges),
            hyphenation,
            rhyme_key: perfect_key(pron),
            vowels: vowel_pattern(pron)
                .into_iter()
                .map(|v| v.label().to_owned())
                .collect(),
        })
    }

    /// Pronunciation of a word as the engine sees it (tests, rhyme scoring).
    pub fn pron(&self, language: SongLanguage, word: &str) -> Option<Pron> {
        self.info(language, word).pron.clone()
    }

    fn rhyme_index(&self, language: SongLanguage) -> &RhymeIndex {
        let cell = match language {
            SongLanguage::En => &self.rhymes_en,
            SongLanguage::De => &self.rhymes_de,
        };
        cell.get_or_init(|| {
            let mut entries = Vec::new();
            for (i, word) in frequency_words(language).enumerate() {
                let rank = u32::try_from(i + 1).unwrap_or(u32::MAX);
                // Clitics ('m, 's) are no suggestions.
                if word.starts_with('\'') {
                    continue;
                }
                let pron = match language {
                    // English candidates must be real dictionary words.
                    SongLanguage::En => cmu_lookup(word),
                    SongLanguage::De => de::g2p(word),
                };
                if let Some(pron) = pron {
                    entries.push(RhymeEntry { word, pron, rank });
                }
            }
            let mut by_last_vowel: HashMap<VowelClass, Vec<usize>> = HashMap::new();
            for (i, entry) in entries.iter().enumerate() {
                if let Some(last) = vowel_pattern(&entry.pron).last() {
                    by_last_vowel.entry(*last).or_default().push(i);
                }
            }
            let max_rank = entries.last().map_or(1, |e| e.rank.max(2));
            RhymeIndex {
                entries,
                by_last_vowel,
                max_rank,
            }
        })
    }

    /// Rhyme suggestions for `word`, best first.
    pub fn rhymes(
        &self,
        language: SongLanguage,
        word: &str,
        query: &RhymeQuery,
    ) -> Vec<RhymeCandidate> {
        let Some(target) = self.pron(language, word.trim()) else {
            return Vec::new();
        };
        let Some(last) = vowel_pattern(&target).last().copied() else {
            return Vec::new();
        };
        let kinds: Vec<RhymeKind> = if query.kinds.is_empty() {
            vec![RhymeKind::Perfect, RhymeKind::Slant, RhymeKind::Assonance]
        } else {
            query.kinds.clone()
        };
        let limit = query.limit.unwrap_or(50).clamp(1, MAX_RHYME_LIMIT) as usize;
        let self_key = normalize_word(word.trim());
        let index = self.rhyme_index(language);
        let ln_max = (index.max_rank as f32).ln();
        let mut out: Vec<RhymeCandidate> = index
            .by_last_vowel
            .get(&last)
            .into_iter()
            .flatten()
            .filter_map(|&i| {
                let entry = &index.entries[i];
                if entry.word == self_key {
                    return None;
                }
                let syllables = entry.pron.syllable_count() as u32;
                if query.syllables.is_some_and(|s| s != syllables) {
                    return None;
                }
                let score = rhyme_score(&target, &entry.pron);
                if !kinds.contains(&score.kind) {
                    return None;
                }
                let freq = 1.0 - 0.5 * (entry.rank as f32).ln() / ln_max;
                Some(RhymeCandidate {
                    word: entry.word.to_owned(),
                    kind: score.kind,
                    score: score.score,
                    rank_score: score.score * freq,
                    syllables,
                    matched_syllables: score.syllables,
                    frequency_rank: Some(entry.rank),
                    capitalized: language == SongLanguage::De
                        && self.german_capitalized(entry.word),
                })
            })
            .collect();
        // Perfect rhymes first, then slant, then assonance; within a kind the
        // frequency-weighted score decides.
        let order = |k: RhymeKind| match k {
            RhymeKind::Perfect => 0,
            RhymeKind::Slant => 1,
            RhymeKind::Assonance => 2,
            _ => 3,
        };
        out.sort_by(|a, b| {
            order(a.kind)
                .cmp(&order(b.kind))
                .then_with(|| b.rank_score.total_cmp(&a.rank_score))
                .then_with(|| a.word.cmp(&b.word))
        });
        out.truncate(limit);
        out
    }

    /// Replaces the user dictionary of `language`.
    pub fn set_user_entries(&self, language: SongLanguage, entries: Vec<UserLexiconEntry>) {
        let map: UserMap = entries
            .into_iter()
            .map(|e| (normalize_word(e.word.trim()), e))
            .collect();
        self.user
            .write()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(language, map);
        self.clear_cache();
    }

    /// User dictionary of `language`, sorted by word.
    pub fn user_entries(&self, language: SongLanguage) -> Vec<UserLexiconEntry> {
        let mut entries: Vec<UserLexiconEntry> = self
            .user
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .get(&language)
            .map(|m| m.values().cloned().collect())
            .unwrap_or_default();
        entries.sort_by_key(|e| normalize_word(&e.word));
        entries
    }

    /// Installs the German synonym resource (separate LGPL data file, S11).
    pub fn set_synonyms_de(&self, index: Arc<SynonymIndex>) {
        *self
            .synonyms_de
            .write()
            .unwrap_or_else(PoisonError::into_inner) = Some(index);
    }

    /// Synonyms of `word` in `language` (empty when unknown or, for German,
    /// when the resource file has not been loaded).
    pub fn synonyms(&self, language: SongLanguage, word: &str) -> Vec<String> {
        match language {
            SongLanguage::En => embedded_english().synonyms(word),
            SongLanguage::De => self
                .synonyms_de
                .read()
                .unwrap_or_else(PoisonError::into_inner)
                .as_ref()
                .map_or_else(Vec::new, |index| index.synonyms(word)),
        }
    }

    fn german_capitalized(&self, word: &str) -> bool {
        self.synonyms_de
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .as_ref()
            .is_some_and(|index| index.is_capitalized(word))
    }
}

impl PhoneticBackend for PhoneticEngine {
    fn word_syllables(&self, language: SongLanguage, word: &str) -> u32 {
        self.info(language, word).syllables
    }

    fn analyze_line(&self, language: SongLanguage, line: &str) -> LinePhonetics {
        let words: Vec<WordSyllables> = tokenize(language, line)
            .into_iter()
            .map(|token| WordSyllables {
                start: token.start,
                end: token.end,
                syllables: match token.kind {
                    TokenKind::Number | TokenKind::Word => {
                        self.info(language, token.text).syllables.max(1)
                    }
                },
                adlib: token.adlib,
            })
            .collect();
        LinePhonetics {
            syllables: words.iter().map(|w| w.syllables).sum(),
            words,
        }
    }
}

/// On-disk format of the user dictionary (`user-lexicon.json`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserLexiconFile {
    version: u32,
    #[serde(default)]
    de: Vec<UserLexiconEntry>,
    #[serde(default)]
    en: Vec<UserLexiconEntry>,
}

/// Checks a user entry: a word with letters, a parsable IPA string and/or a
/// syllable count of 1–20.
pub fn validate_user_entry(entry: &UserLexiconEntry) -> Result<()> {
    let word = entry.word.trim();
    if word.is_empty() || word.chars().count() > MAX_WORD_LEN || word.contains(char::is_whitespace)
    {
        return Err(Error::InvalidArgument("user lexicon: invalid word".into()));
    }
    if entry.ipa.is_none() && entry.syllables.is_none() {
        return Err(Error::InvalidArgument(
            "user lexicon: give a pronunciation or a syllable count".into(),
        ));
    }
    if let Some(ipa) = &entry.ipa
        && parse_ipa(ipa).is_none()
    {
        return Err(Error::InvalidArgument(format!(
            "user lexicon: cannot read pronunciation {ipa:?}"
        )));
    }
    if entry.syllables.is_some_and(|s| !(1..=20).contains(&s)) {
        return Err(Error::InvalidArgument(
            "user lexicon: syllables must be 1–20".into(),
        ));
    }
    Ok(())
}

/// Loads the user dictionary from `path` into `engine` (missing file = empty;
/// invalid entries are skipped).
pub fn load_user_lexicon(engine: &PhoneticEngine, path: &Path) -> Result<()> {
    let file: UserLexiconFile = match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|e| Error::InvalidArgument(format!("user lexicon: {e}")))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => UserLexiconFile::default(),
        Err(e) => return Err(Error::io(path, e)),
    };
    let keep = |v: Vec<UserLexiconEntry>| -> Vec<UserLexiconEntry> {
        v.into_iter()
            .filter(|e| validate_user_entry(e).is_ok())
            .collect()
    };
    engine.set_user_entries(SongLanguage::De, keep(file.de));
    engine.set_user_entries(SongLanguage::En, keep(file.en));
    Ok(())
}

/// Writes the user dictionary of `engine` to `path` atomically.
pub fn save_user_lexicon(engine: &PhoneticEngine, path: &Path) -> Result<()> {
    let file = UserLexiconFile {
        version: 1,
        de: engine.user_entries(SongLanguage::De),
        en: engine.user_entries(SongLanguage::En),
    };
    let json = serde_json::to_vec_pretty(&file)
        .map_err(|e| Error::InvalidArgument(format!("user lexicon: {e}")))?;
    crate::io::write_atomic(path, &json)?;
    Ok(())
}

/// Adds or replaces one user entry (validated) and returns the new list.
pub fn upsert_user_entry(
    engine: &PhoneticEngine,
    language: SongLanguage,
    entry: UserLexiconEntry,
) -> Result<Vec<UserLexiconEntry>> {
    validate_user_entry(&entry)?;
    let key = normalize_word(entry.word.trim());
    let mut entries: Vec<UserLexiconEntry> = engine
        .user_entries(language)
        .into_iter()
        .filter(|e| normalize_word(e.word.trim()) != key)
        .collect();
    entries.push(UserLexiconEntry {
        word: entry.word.trim().to_owned(),
        ..entry
    });
    engine.set_user_entries(language, entries);
    Ok(engine.user_entries(language))
}

/// Removes a user entry (case-insensitive) and returns the new list.
pub fn remove_user_entry(
    engine: &PhoneticEngine,
    language: SongLanguage,
    word: &str,
) -> Vec<UserLexiconEntry> {
    let key = normalize_word(word.trim());
    let entries: Vec<UserLexiconEntry> = engine
        .user_entries(language)
        .into_iter()
        .filter(|e| normalize_word(e.word.trim()) != key)
        .collect();
    engine.set_user_entries(language, entries);
    engine.user_entries(language)
}
