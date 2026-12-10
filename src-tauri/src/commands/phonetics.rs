//! Phonetics commands (plan S07 syllable basics, S10 offline engine).
//!
//! All commands use the process-wide [`lwh_core::phonetics::engine`]; the
//! user dictionary lives in `<data>/user-lexicon.json` and is loaded at start.

use lwh_core::phonetics::{
    LinePhonetics, MAX_LINES_PER_REQUEST, PhoneticBackend, RhymeCandidate, RhymeQuery,
    SectionRhymeAnalysis, UserLexiconEntry, WordPhonetics, engine, remove_user_entry,
    save_user_lexicon, upsert_user_entry,
};
use lwh_core::project::SongLanguage;
use tauri::State;

use crate::error::CommandError;
use crate::state::AppState;

/// Most characters `rhymes_find`/`phonetics_word` accept for the word.
const MAX_QUERY_CHARS: usize = 64;
/// Most lines one section rhyme analysis accepts (plan S11).
const MAX_RHYME_LINES: usize = 2000;
/// Most synonyms one query returns (plan S11).
const MAX_SYNONYMS: usize = 32;

fn invalid(message: String) -> CommandError {
    CommandError::from(lwh_core::Error::InvalidArgument(message))
}

/// Syllable counts (per line and per word) for a batch of lyric lines.
///
/// The signature is stable since S07; S10 swapped the heuristic for the
/// lexicon engine and added the `adlib` flag per word.
#[tauri::command]
pub fn phonetics_analyze_lines(
    language: SongLanguage,
    lines: Vec<String>,
) -> Result<Vec<LinePhonetics>, CommandError> {
    if lines.len() > MAX_LINES_PER_REQUEST {
        return Err(invalid(format!(
            "too many lines ({} > {MAX_LINES_PER_REQUEST})",
            lines.len()
        )));
    }
    Ok(engine().analyze_lines(language, &lines))
}

/// Phonetic details of one word: IPA, syllables with stress, hyphenation,
/// rhyme key and source (lexicon, rules, user dictionary).
#[tauri::command]
pub fn phonetics_word(
    language: SongLanguage,
    word: String,
) -> Result<Option<WordPhonetics>, CommandError> {
    if word.chars().count() > MAX_QUERY_CHARS {
        return Err(invalid("word too long".into()));
    }
    Ok(engine().word(language, &word))
}

/// Rhyme suggestions for `word`, best first (score weighted by frequency).
#[tauri::command]
pub async fn rhymes_find(
    language: SongLanguage,
    word: String,
    query: RhymeQuery,
) -> Result<Vec<RhymeCandidate>, CommandError> {
    if word.chars().count() > MAX_QUERY_CHARS {
        return Err(invalid("word too long".into()));
    }
    // The first query of a language builds its index: keep it off the main thread.
    tauri::async_runtime::spawn_blocking(move || engine().rhymes(language, &word, &query))
        .await
        .map_err(|e| invalid(format!("rhyme search failed: {e}")))
}

/// Rhyme analysis of one section's lines: end/internal spans with scheme
/// groups, per-line stress patterns and vowel spans (plan S11).
#[tauri::command]
pub async fn rhymes_analyze(
    language: SongLanguage,
    lines: Vec<String>,
) -> Result<SectionRhymeAnalysis, CommandError> {
    if lines.len() > MAX_RHYME_LINES {
        return Err(invalid(format!(
            "too many lines ({} > {MAX_RHYME_LINES})",
            lines.len()
        )));
    }
    tauri::async_runtime::spawn_blocking(move || engine().analyze_rhymes(language, &lines))
        .await
        .map_err(|e| invalid(format!("rhyme analysis failed: {e}")))
}

/// Synonyms of `word` (WordNet EN embedded, OpenThesaurus DE resource; S11).
#[tauri::command]
pub fn synonyms_find(language: SongLanguage, word: String) -> Result<Vec<String>, CommandError> {
    if word.chars().count() > MAX_QUERY_CHARS {
        return Err(invalid("word too long".into()));
    }
    let mut synonyms = engine().synonyms(language, &word);
    synonyms.truncate(MAX_SYNONYMS);
    Ok(synonyms)
}

/// The user dictionary of `language`, sorted by word.
#[tauri::command]
pub fn user_lexicon_list(language: SongLanguage) -> Vec<UserLexiconEntry> {
    engine().user_entries(language)
}

/// Adds or replaces a user dictionary entry and saves the dictionary.
#[tauri::command]
pub fn user_lexicon_set(
    state: State<'_, AppState>,
    language: SongLanguage,
    entry: UserLexiconEntry,
) -> Result<Vec<UserLexiconEntry>, CommandError> {
    let entries = upsert_user_entry(engine(), language, entry)?;
    save_user_lexicon(engine(), &state.paths.user_lexicon_file())?;
    Ok(entries)
}

/// Removes a user dictionary entry (case-insensitive) and saves the dictionary.
#[tauri::command]
pub fn user_lexicon_remove(
    state: State<'_, AppState>,
    language: SongLanguage,
    word: String,
) -> Result<Vec<UserLexiconEntry>, CommandError> {
    let entries = remove_user_entry(engine(), language, &word);
    save_user_lexicon(engine(), &state.paths.user_lexicon_file())?;
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyzes_lines_in_order_and_rejects_huge_batches() {
        let result =
            phonetics_analyze_lines(SongLanguage::De, vec!["Regen".into(), String::new()]).unwrap();
        assert_eq!(
            result.iter().map(|l| l.syllables).collect::<Vec<_>>(),
            [2, 0]
        );
        let huge = vec![String::new(); MAX_LINES_PER_REQUEST + 1];
        assert!(phonetics_analyze_lines(SongLanguage::En, huge).is_err());
    }

    #[test]
    fn word_details_and_limits() {
        let info = phonetics_word(SongLanguage::De, "Regenbogen".into())
            .unwrap()
            .unwrap();
        assert_eq!(info.hyphenation, ["Re", "gen", "bo", "gen"]);
        assert_eq!(info.syllable_count, 4);
        assert!(
            phonetics_word(SongLanguage::De, "…".into())
                .unwrap()
                .is_none()
        );
        assert!(phonetics_word(SongLanguage::De, "a".repeat(65)).is_err());
    }

    #[test]
    fn rhyme_analysis_and_synonyms_commands() {
        let lines = vec![
            "Die Nacht ist kalt und fern".into(),
            "Ich hab dich so gern".into(),
        ];
        let analysis = rhymes_analyze(SongLanguage::De, lines);
        let analysis = tauri::async_runtime::block_on(analysis).unwrap();
        assert_eq!(analysis.lines.len(), 2);
        assert_eq!(analysis.lines[0].schema.as_deref(), Some("A"));
        assert!(synonyms_find(SongLanguage::En, "a".repeat(65)).is_err());
        let happy = synonyms_find(SongLanguage::En, "happy".into()).unwrap();
        assert!(happy.iter().any(|w| w == "glad"), "{happy:?}");
    }
}
