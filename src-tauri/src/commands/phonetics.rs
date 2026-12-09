//! Phonetics commands (plan S07: syllable basics; S10 swaps the backend).

use lwh_core::phonetics::{
    HeuristicBackend, LinePhonetics, MAX_LINES_PER_REQUEST, PhoneticBackend,
};
use lwh_core::project::SongLanguage;

use crate::error::CommandError;

/// Syllable counts (per line and per word) for a batch of lyric lines.
///
/// The signature is stable across S07 → S10: only the backend behind it
/// changes from the heuristic to the lexicon engine.
#[tauri::command]
pub fn phonetics_analyze_lines(
    language: SongLanguage,
    lines: Vec<String>,
) -> Result<Vec<LinePhonetics>, CommandError> {
    if lines.len() > MAX_LINES_PER_REQUEST {
        return Err(CommandError::from(lwh_core::Error::InvalidArgument(
            format!("too many lines ({} > {MAX_LINES_PER_REQUEST})", lines.len()),
        )));
    }
    Ok(HeuristicBackend.analyze_lines(language, &lines))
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
}
