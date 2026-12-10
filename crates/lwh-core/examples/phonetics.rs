//! Prints the phonetics of words and their best rhymes (plan S10).
//!
//! Usage: `cargo run -p lwh-core --release --example phonetics -- <de|en> <word>…`

use std::time::Instant;

use lwh_core::phonetics::{PhoneticBackend, PhoneticEngine, RhymeQuery};
use lwh_core::project::SongLanguage;

#[allow(clippy::print_stdout, clippy::print_stderr)]
fn main() {
    let mut args = std::env::args().skip(1);
    let language = match args.next().as_deref() {
        Some("de") => SongLanguage::De,
        Some("en") => SongLanguage::En,
        _ => {
            eprintln!("usage: phonetics <de|en> <word>…");
            std::process::exit(2);
        }
    };
    let engine = PhoneticEngine::new();
    let started = Instant::now();
    let _ = engine.word(language, "warm");
    println!(
        "lexicon start: {:.1} ms",
        started.elapsed().as_secs_f64() * 1000.0
    );
    let lines: Vec<String> = (0..100)
        .map(|i| format!("Nachts in der Stadt, das Licht ist kalt, running through the night {i}"))
        .collect();
    let _ = engine.analyze_lines(language, &lines);
    let started = Instant::now();
    let _ = engine.analyze_lines(language, &lines);
    println!(
        "100 lines (warm): {:.2} ms",
        started.elapsed().as_secs_f64() * 1000.0
    );
    for word in args {
        let Some(info) = engine.word(language, &word) else {
            println!("{word}: –");
            continue;
        };
        println!(
            "{word}: {} · {} Silben · {} · {:?} · Reimschlüssel {} · Vokale {}",
            info.ipa,
            info.syllable_count,
            info.hyphenation.join("·"),
            info.source,
            info.rhyme_key,
            info.vowels.join(" ")
        );
        let started = Instant::now();
        let rhymes = engine.rhymes(
            language,
            &word,
            &RhymeQuery {
                kinds: vec![],
                syllables: None,
                limit: Some(12),
            },
        );
        let list: Vec<String> = rhymes
            .iter()
            .map(|r| format!("{} ({:?} {:.2})", r.word, r.kind, r.score))
            .collect();
        println!(
            "  rhymes in {:.1} ms: {}",
            started.elapsed().as_secs_f64() * 1000.0,
            list.join(", ")
        );
    }
}
