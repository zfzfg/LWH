//! Quality gates of the phonetics engine (plan S10): German syllable quota,
//! English lexicon and rule fallback, rhyme tables and performance budgets.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Instant;

use lwh_core::phonetics::{
    HeuristicBackend, PhoneticBackend, PhoneticEngine, PhoneticSource, RhymeKind, RhymeQuery,
    UserLexiconEntry, en, engine, lexicon, rhyme_score,
};
use lwh_core::project::SongLanguage;

const DE_FIXTURE: &str = include_str!("fixtures/phonetics_de.tsv");
const SHARED_FIXTURE: &str = include_str!("fixtures/syllables.json");

fn german_cases() -> Vec<(String, u32)> {
    DE_FIXTURE
        .lines()
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| {
            let (w, n) = l.split_once('\t').unwrap();
            (w.to_owned(), n.trim().parse().unwrap())
        })
        .collect()
}

#[test]
fn german_syllables_reach_95_percent() {
    let cases = german_cases();
    assert!(cases.len() >= 300, "curated list must have ≥ 300 words");
    let e = PhoneticEngine::new();
    let misses: Vec<String> = cases
        .iter()
        .filter_map(|(w, n)| {
            let got = e.word_syllables(SongLanguage::De, w);
            (got != *n).then(|| format!("{w} ({got} ≠ {n})"))
        })
        .collect();
    let accuracy = 1.0 - misses.len() as f64 / cases.len() as f64;
    assert!(
        accuracy >= 0.95,
        "German accuracy {:.1} % < 95 %; misses: {misses:?}",
        accuracy * 100.0
    );
}

#[test]
fn engine_passes_the_shared_heuristic_fixture() {
    #[derive(serde::Deserialize)]
    struct Case {
        lang: SongLanguage,
        word: String,
        syllables: u32,
    }
    let cases: Vec<Case> = serde_json::from_str(SHARED_FIXTURE).unwrap();
    let e = PhoneticEngine::new();
    let misses: Vec<String> = cases
        .iter()
        .filter_map(|c| {
            let got = e.word_syllables(c.lang, &c.word);
            (got != c.syllables).then(|| format!("{} ({got} ≠ {})", c.word, c.syllables))
        })
        .collect();
    assert!(misses.is_empty(), "engine misses: {misses:?}");
}

#[test]
fn english_lexicon_words_are_exact() {
    let e = PhoneticEngine::new();
    for (word, ipa, syllables) in [
        ("rhyme", "raɪm", 1),
        ("create", "kri.ˈeɪt", 2),
        ("beautiful", "ˈbju.tə.fəl", 3),
        ("fire", "ˈfaɪ.ɚ", 2),
        ("every", "ˈɛ.vɚ.i", 3),
        ("microphone", "ˈmaɪ.krə.ˌfoʊn", 3),
    ] {
        let info = e.word(SongLanguage::En, word).unwrap();
        assert_eq!(info.source, PhoneticSource::Lexicon, "{word}");
        assert_eq!(info.ipa, ipa, "{word}");
        assert_eq!(info.syllable_count, syllables, "{word}");
    }
    // Every CMUdict entry is served from the lexicon with its own syllable count.
    let mut checked = 0;
    for (word, arpabet) in lexicon::cmu_entries().step_by(97) {
        let expected = arpabet
            .split_whitespace()
            .filter(|p| p.ends_with(['0', '1', '2']))
            .count() as u32;
        let (pron, from_lexicon) = en::pronounce(word).unwrap();
        assert!(from_lexicon, "{word}");
        assert_eq!(pron.syllable_count() as u32, expected, "{word}");
        checked += 1;
    }
    assert!(checked > 1000);
}

#[test]
fn english_rule_fallback_reaches_90_percent_on_held_out_words() {
    // Held-out sample: every 7th CMUdict word that is also in the frequency
    // list (real vocabulary rather than names and acronyms). The rules never
    // see the lexicon.
    let mut total = 0usize;
    let mut misses = Vec::new();
    for (word, arpabet) in lexicon::cmu_entries() {
        if !word.bytes().all(|b| b.is_ascii_lowercase()) {
            continue;
        }
        if lexicon::frequency_rank(SongLanguage::En, word).is_none() {
            continue;
        }
        total += 1;
        if !total.is_multiple_of(7) {
            continue;
        }
        let expected = arpabet
            .split_whitespace()
            .filter(|p| p.ends_with(['0', '1', '2']))
            .count();
        let got = en::letter_to_sound(word).unwrap().syllable_count();
        if got != expected {
            misses.push(format!("{word} ({got} ≠ {expected})"));
        }
    }
    let sample = total / 7;
    let accuracy = 1.0 - misses.len() as f64 / sample as f64;
    assert!(sample > 2000, "sample too small: {sample}");
    assert!(
        accuracy >= 0.90,
        "rule fallback {:.1} % < 90 % on {sample} words; first misses: {:?}",
        accuracy * 100.0,
        &misses[..misses.len().min(60)]
    );
}

#[test]
fn rhyme_pairs() {
    let e = PhoneticEngine::new();
    let pairs: &[(SongLanguage, &str, &str, RhymeKind, u32)] = &[
        (SongLanguage::De, "Regen", "Segen", RhymeKind::Perfect, 2),
        (SongLanguage::De, "Nacht", "Macht", RhymeKind::Perfect, 1),
        (SongLanguage::De, "Herz", "Schmerz", RhymeKind::Perfect, 1),
        (SongLanguage::De, "Feuer", "teuer", RhymeKind::Perfect, 2),
        (SongLanguage::De, "Licht", "Gedicht", RhymeKind::Perfect, 1),
        (SongLanguage::De, "Station", "Nation", RhymeKind::Perfect, 3),
        (SongLanguage::De, "Regen", "Leben", RhymeKind::Slant, 2),
        (SongLanguage::De, "Straße", "Phrase", RhymeKind::Slant, 2),
        (SongLanguage::De, "Nacht", "hart", RhymeKind::Assonance, 1),
        (SongLanguage::De, "Liebe", "Diebe", RhymeKind::Perfect, 2),
        (
            SongLanguage::De,
            "Regenbogen",
            "gelogen",
            RhymeKind::Slant,
            2,
        ),
        (SongLanguage::En, "night", "light", RhymeKind::Perfect, 1),
        (SongLanguage::En, "fire", "higher", RhymeKind::Perfect, 2),
        (SongLanguage::En, "money", "honey", RhymeKind::Perfect, 2),
        (SongLanguage::En, "nation", "station", RhymeKind::Perfect, 2),
        (SongLanguage::En, "time", "line", RhymeKind::Slant, 1),
        (SongLanguage::En, "home", "alone", RhymeKind::Slant, 1),
        (SongLanguage::En, "love", "enough", RhymeKind::Slant, 1),
        (SongLanguage::En, "love", "must", RhymeKind::Assonance, 1),
        (SongLanguage::En, "hustle", "muscle", RhymeKind::Perfect, 2),
    ];
    for &(language, a, b, kind, syllables) in pairs {
        let pa = e.pron(language, a).unwrap();
        let pb = e.pron(language, b).unwrap();
        let score = rhyme_score(&pa, &pb);
        assert_eq!(score.kind, kind, "{a}/{b}: {score:?}");
        assert!(score.syllables >= syllables.min(1), "{a}/{b}: {score:?}");
        if kind == RhymeKind::Perfect {
            assert_eq!(score.syllables, syllables, "{a}/{b}: {score:?}");
        }
    }
    for &(language, a, b) in &[
        (SongLanguage::De, "Regen", "Haus"),
        (SongLanguage::De, "Regen", "haben"),
        (SongLanguage::De, "Feuer", "Mauer"),
        (SongLanguage::En, "night", "table"),
        (SongLanguage::En, "fire", "her"),
        (SongLanguage::En, "money", "me"),
    ] {
        let score = rhyme_score(&e.pron(language, a).unwrap(), &e.pron(language, b).unwrap());
        assert_eq!(score.kind, RhymeKind::None, "{a}/{b}");
    }
}

#[test]
fn rhyme_search_finds_common_rhymes_first() {
    let e = engine();
    let query = RhymeQuery {
        kinds: vec![RhymeKind::Perfect],
        syllables: None,
        limit: Some(30),
    };
    let en: Vec<String> = e
        .rhymes(SongLanguage::En, "night", &query)
        .into_iter()
        .map(|c| c.word)
        .collect();
    for w in ["light", "right", "fight"] {
        assert!(en.contains(&w.to_owned()), "{w} missing in {en:?}");
    }
    assert!(!en.contains(&"night".to_owned()));
    let de = e.rhymes(SongLanguage::De, "Herz", &query);
    assert!(de.iter().any(|c| c.word == "schmerz"), "{de:?}");
    let two = e.rhymes(
        SongLanguage::De,
        "Regen",
        &RhymeQuery {
            kinds: vec![],
            syllables: Some(2),
            limit: Some(20),
        },
    );
    assert!(!two.is_empty() && two.iter().all(|c| c.syllables == 2));
    // Ordered by kind (perfect → slant → assonance), then by rank score.
    let order = |k: RhymeKind| match k {
        RhymeKind::Perfect => 0,
        RhymeKind::Slant => 1,
        _ => 2,
    };
    assert!(two.windows(2).all(|w| {
        let (a, b) = (order(w[0].kind), order(w[1].kind));
        a < b || (a == b && w[0].rank_score >= w[1].rank_score)
    }));
    assert_eq!(two[0].kind, RhymeKind::Perfect, "{two:?}");
}

#[test]
fn user_lexicon_overrides_and_persists() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("user-lexicon.json");
    let e = PhoneticEngine::new();
    assert_eq!(e.word_syllables(SongLanguage::De, "Skrrt"), 1);
    lwh_core::phonetics::upsert_user_entry(
        &e,
        SongLanguage::De,
        UserLexiconEntry {
            word: "Yallah".into(),
            ipa: Some("ˈjal.la".into()),
            syllables: None,
        },
    )
    .unwrap();
    lwh_core::phonetics::upsert_user_entry(
        &e,
        SongLanguage::De,
        UserLexiconEntry {
            word: "Theater".into(),
            ipa: None,
            syllables: Some(2),
        },
    )
    .unwrap();
    assert!(
        lwh_core::phonetics::upsert_user_entry(
            &e,
            SongLanguage::De,
            UserLexiconEntry {
                word: "x".into(),
                ipa: Some("§§".into()),
                syllables: None
            },
        )
        .is_err()
    );
    assert_eq!(e.word_syllables(SongLanguage::De, "theater"), 2);
    let info = e.word(SongLanguage::De, "yallah").unwrap();
    assert_eq!(info.source, PhoneticSource::User);
    assert_eq!(info.ipa, "ˈjal.la");
    lwh_core::phonetics::save_user_lexicon(&e, &path).unwrap();

    let fresh = PhoneticEngine::new();
    lwh_core::phonetics::load_user_lexicon(&fresh, &path).unwrap();
    assert_eq!(fresh.word_syllables(SongLanguage::De, "Theater"), 2);
    let left = lwh_core::phonetics::remove_user_entry(&fresh, SongLanguage::De, "THEATER");
    assert_eq!(left.len(), 1);
    assert_eq!(fresh.word_syllables(SongLanguage::De, "Theater"), 3);
    // A missing file is an empty dictionary.
    lwh_core::phonetics::load_user_lexicon(&fresh, &dir.path().join("none.json")).unwrap();
    assert!(fresh.user_entries(SongLanguage::De).is_empty());
}

#[test]
fn lines_count_numbers_adlibs_and_contractions() {
    let e = PhoneticEngine::new();
    let line = e.analyze_line(SongLanguage::En, "Back in 1999 (yeah) we was rollin'");
    let counts: Vec<(u32, bool)> = line.words.iter().map(|w| (w.syllables, w.adlib)).collect();
    assert_eq!(
        counts,
        [
            (1, false),
            (1, false),
            (5, false),
            (1, true),
            (1, false),
            (1, false),
            (2, false)
        ]
    );
    let de = e.analyze_line(SongLanguage::De, "24/7 wach, hab's nich' gesagt (yeah)");
    assert_eq!(de.syllables, 4 + 2 + 1 + 1 + 1 + 2 + 1);
    assert!(de.words.last().unwrap().adlib);
}

#[test]
fn performance_budgets() {
    // Lexicon start (CMUdict index + German lexicon) in a fresh engine.
    let start = Instant::now();
    let e = PhoneticEngine::new();
    let _ = e.word(SongLanguage::En, "warm");
    let _ = e.word(SongLanguage::De, "warm");
    let startup = start.elapsed();
    let lines: Vec<String> = (0..100)
        .map(|i| {
            if i % 2 == 0 {
                format!("Nachts in der Stadt, das Licht ist kalt, Zeile {i}")
            } else {
                format!("Running through the city lights tonight, line {i}")
            }
        })
        .collect();
    let _ = e.analyze_lines(SongLanguage::De, &lines);
    let warm = Instant::now();
    let result = e.analyze_lines(SongLanguage::De, &lines);
    let warm_elapsed = warm.elapsed();
    assert_eq!(result.len(), 100);
    // Budgets of §2.5 are for release builds; debug builds get a 10× allowance.
    let factor = if cfg!(debug_assertions) { 10 } else { 1 };
    assert!(
        startup.as_millis() < 100 * factor,
        "lexicon start took {startup:?}"
    );
    assert!(
        warm_elapsed.as_millis() < 20 * factor,
        "100 lines (warm) took {warm_elapsed:?}"
    );
    // The heuristic stays available as the demo reference.
    assert_eq!(
        HeuristicBackend.word_syllables(SongLanguage::De, "Regen"),
        2
    );
}
