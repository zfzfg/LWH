//! Local phonetic check of generated suggestions (plan S12): syllable count
//! against the target and rhyme against the rhyme target, using the offline
//! phonetic engine (plan S10 notes). Suggestions are sorted by fit so the
//! best proposal comes first; the frontend badges show the same numbers.

use lwh_core::phonetics::{PhoneticBackend, RhymeKind, engine, rhyme_score, tokenize};
use lwh_core::project::SongLanguage;

use super::AiSuggestion;

/// Last word of `text` (normalized for pronunciation lookup), if any.
fn last_word(language: SongLanguage, text: &str) -> Option<String> {
    let tokens = tokenize::tokenize(language, text);
    tokens
        .iter()
        .rev()
        .find(|token| !token.adlib)
        .or_else(|| tokens.last())
        .map(|token| token.text.to_owned())
}

fn rhyme_rank(kind: Option<RhymeKind>) -> i32 {
    match kind {
        Some(RhymeKind::Perfect) => 3,
        Some(RhymeKind::Slant) => 2,
        Some(RhymeKind::Assonance) => 1,
        Some(RhymeKind::Identical) => 0,
        _ => -1,
    }
}

/// Enriches raw suggestion texts with syllable/rhyme checks and sorts by fit:
/// within the syllable range (target ± `tolerance`, S15) first, then rhyme
/// quality, then closeness in syllables.
pub fn enrich_suggestions(
    language: SongLanguage,
    texts: Vec<String>,
    target_syllables: Option<u32>,
    tolerance: u32,
    rhyme_target: Option<&str>,
) -> Vec<AiSuggestion> {
    let engine = engine();
    let target_pron = rhyme_target
        .map(str::trim)
        .filter(|word| !word.is_empty())
        .and_then(|word| last_word(language, word))
        .and_then(|word| engine.pron(language, &word));

    let mut suggestions: Vec<AiSuggestion> = texts
        .into_iter()
        .map(|text| {
            let line = engine.analyze_lines(language, std::slice::from_ref(&text));
            let syllables = line.first().map_or(0, |line| line.syllables);
            let (rhyme_kind, score) = match (&target_pron, last_word(language, &text)) {
                (Some(target), Some(word)) => match engine.pron(language, &word) {
                    Some(pron) => {
                        let scored = rhyme_score(&pron, target);
                        if scored.syllables == 0 || scored.kind == RhymeKind::None {
                            (None, Some(0.0))
                        } else {
                            (Some(scored.kind), Some(scored.score))
                        }
                    }
                    None => (None, None),
                },
                _ => (None, None),
            };
            AiSuggestion {
                matches_syllables: target_syllables
                    .is_some_and(|target| syllables.abs_diff(target) <= tolerance),
                syllable_tolerance: if target_syllables.is_some() {
                    tolerance
                } else {
                    0
                },
                rhyme_target: target_pron
                    .as_ref()
                    .and(rhyme_target.map(|word| word.trim().to_owned())),
                text,
                syllables,
                target_syllables,
                rhyme_kind,
                rhyme_score: score,
            }
        })
        .collect();

    suggestions.sort_by(|a, b| {
        b.matches_syllables
            .cmp(&a.matches_syllables)
            .then_with(|| rhyme_rank(b.rhyme_kind).cmp(&rhyme_rank(a.rhyme_kind)))
            .then_with(|| {
                b.rhyme_score
                    .unwrap_or(0.0)
                    .partial_cmp(&a.rhyme_score.unwrap_or(0.0))
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| {
                let delta = |s: &AiSuggestion| {
                    s.target_syllables
                        .map_or(0, |target| s.syllables.abs_diff(target))
                };
                delta(a).cmp(&delta(b))
            })
    });
    suggestions
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn syllable_target_and_rhyme_drive_sorting() {
        // Target: 6 syllables, rhyme with "gern".
        let texts = vec![
            "Ich hab dich so gern".to_owned(), // 5 syllables? checked below, rhymes
            "Die Nacht ist kalt und fern".to_owned(),
            "Kalt".to_owned(),
        ];
        let out = enrich_suggestions(SongLanguage::De, texts, Some(6), 0, Some("gern"));
        assert_eq!(out.len(), 3);
        for suggestion in &out {
            assert!(suggestion.syllables > 0, "{suggestion:?}");
        }
        // "fern" rhymes with "gern" (slant/perfect family): it must outrank "Kalt".
        let fern_pos = out.iter().position(|s| s.text.contains("fern")).unwrap();
        let kalt_pos = out.iter().position(|s| s.text == "Kalt").unwrap();
        assert!(fern_pos < kalt_pos, "{out:?}");
        assert!(out[fern_pos].rhyme_kind.is_some(), "{out:?}");
    }

    #[test]
    fn exact_syllable_match_sorts_first() {
        let out = enrich_suggestions(
            SongLanguage::De,
            vec!["Kalt".to_owned(), "Die Nacht ist kalt und fern".to_owned()],
            Some(6),
            0,
            None,
        );
        // "Die Nacht ist kalt und fern" = 6 syllables (Die1 Nacht1 ist1 kalt1 und1 fern1).
        assert_eq!(out[0].text, "Die Nacht ist kalt und fern");
        assert!(out[0].matches_syllables);
        assert_eq!(out[0].rhyme_kind, None);
    }

    #[test]
    fn tolerance_accepts_nearby_counts() {
        // 6 syllables against a target of 7: a miss when exact, a hit at ±1.
        let text = vec!["Die Nacht ist kalt und fern".to_owned()];
        let exact = enrich_suggestions(SongLanguage::De, text.clone(), Some(7), 0, None);
        assert!(!exact[0].matches_syllables);
        let flexible = enrich_suggestions(SongLanguage::De, text.clone(), Some(7), 1, None);
        assert!(flexible[0].matches_syllables);
        assert_eq!(flexible[0].syllable_tolerance, 1);
        let untargeted = enrich_suggestions(SongLanguage::De, text, None, 1, None);
        assert_eq!(untargeted[0].syllable_tolerance, 0);
        assert!(!untargeted[0].matches_syllables);
    }

    #[test]
    fn empty_input_yields_empty_output() {
        assert!(
            enrich_suggestions(SongLanguage::En, Vec::new(), Some(8), 1, Some("night")).is_empty()
        );
    }
}
