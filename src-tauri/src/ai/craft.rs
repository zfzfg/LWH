//! Context analysis for the writing tasks (plan S15, user request): the
//! assistant sees more than the last word to rhyme on.
//!
//! For the lines before the cursor it derives, with the offline phonetic
//! engine (plan S10/S11):
//! - which bars each line uses and how dense it is (syllables per beat),
//! - syllables and stress pattern per line,
//! - the rhyme scheme and its pattern (couplets, alternating, …) – which also
//!   decides *which* earlier line the next one has to rhyme with,
//! - stylistic devices (internal and multisyllabic rhymes, alliteration,
//!   anaphora, repetition, similes, questions) and recurring images,
//!
//! and from that a flexible syllable target (value plus tolerance) instead
//! of a fixed count: the rhyme partner's length when the scheme has one,
//! otherwise the writer's own recent line lengths, otherwise the grid's flow
//! target. Everything here is pure and deterministic (tested below); the
//! prompt rules (original lines, no artist imitation) stay in `prompts.rs`.

use lwh_core::phonetics::{RhymeRole, engine, tokenize};
use lwh_core::project::SongLanguage;

use super::{AiRunRequest, AiTask};

/// Most context lines analysed (the frontend sends at most 8).
const MAX_LINES: usize = 12;
/// Most recurring images listed in the prompt.
const MAX_MOTIFS: usize = 6;

/// Analysis of one context line.
#[derive(Debug, Clone, PartialEq)]
pub struct LineCraft {
    /// The line text.
    pub text: String,
    /// Bars the line covers (1-based display, e.g. `9`, `9–10`, `9½`), when
    /// the bar layout is known.
    pub bars: Option<String>,
    /// Syllables (local phonetic engine, ad-libs excluded).
    pub syllables: u32,
    /// Syllables per beat, when the beats per line are known.
    pub per_beat: Option<f64>,
    /// Stress pattern, `/` stressed, `x` unstressed, words separated by spaces.
    pub stress: String,
    /// Rhyme scheme letter of the line's end rhyme (`A`, `B`, …), if any.
    pub letter: Option<String>,
    /// Last word of the line.
    pub end_word: Option<String>,
}

/// Rhyme pattern recognised in the context lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RhymePattern {
    /// AABB: pairs of rhyming lines.
    Couplets,
    /// ABAB: every line rhymes with the one two lines earlier.
    Alternating,
    /// AAAA: every line on the same rhyme.
    Monorhyme,
}

impl RhymePattern {
    fn describe(self) -> &'static str {
        match self {
            Self::Couplets => "AABB (rhyming couplets)",
            Self::Alternating => "ABAB (alternating rhymes)",
            Self::Monorhyme => "AAAA (one rhyme throughout)",
        }
    }
}

/// Where a syllable target comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TargetBasis {
    /// The earlier line the new line rhymes with (0-based context index).
    RhymePartner(usize),
    /// The writer's own recent line lengths.
    RecentLines,
    /// The grid's flow target (no lines yet).
    Grid,
}

/// Flexible syllable target of the line to write.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SyllableTarget {
    /// Target syllables.
    pub value: u32,
    /// Accepted deviation in both directions.
    pub tolerance: u32,
    /// Why this value.
    pub basis: TargetBasis,
}

impl SyllableTarget {
    /// Lowest accepted count.
    pub fn min(&self) -> u32 {
        self.value.saturating_sub(self.tolerance).max(1)
    }

    /// Highest accepted count.
    pub fn max(&self) -> u32 {
        self.value + self.tolerance
    }
}

/// What the next line has to rhyme with, decided by the scheme.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RhymePlan {
    /// No scheme recognised: the request's rhyme target (previous line) stays.
    Keep,
    /// Rhyme with this earlier line (0-based context index) and word.
    Partner { line: usize, word: String },
    /// The scheme opens a new rhyme here.
    NewRhyme,
}

/// The complete context analysis of one request.
#[derive(Debug, Clone, PartialEq)]
pub struct CraftAnalysis {
    /// Per-line analysis, oldest first.
    pub lines: Vec<LineCraft>,
    /// Rhyme scheme letters of the analysed lines (`A B A ·`).
    pub scheme: Option<String>,
    /// Recognised rhyme pattern.
    pub pattern: Option<RhymePattern>,
    /// Rhyme decision for the new line.
    pub rhyme: RhymePlan,
    /// Stylistic devices found (English descriptions for the prompt).
    pub devices: Vec<String>,
    /// Recurring words and images.
    pub motifs: Vec<String>,
    /// Flexible syllable target of the new line.
    pub target: Option<SyllableTarget>,
    /// Bars of the new line (display), when the layout is known.
    pub next_bars: Option<String>,
    /// Beats one line spans, when known.
    pub beats_per_line: Option<f64>,
}

impl CraftAnalysis {
    /// Effective rhyme target word for prompt and local check.
    pub fn rhyme_target<'a>(&'a self, request: &'a AiRunRequest) -> Option<&'a str> {
        match &self.rhyme {
            RhymePlan::Partner { word, .. } => Some(word.as_str()),
            RhymePlan::NewRhyme => None,
            RhymePlan::Keep => request
                .rhyme_target
                .as_deref()
                .map(str::trim)
                .filter(|w| !w.is_empty()),
        }
    }
}

/// Formats the bars of a line that starts at 0-based `start` and spans
/// `length` bars as 1-based display text.
pub fn bar_label(start: f64, length: f64) -> String {
    fn fmt(bar0: f64) -> String {
        let whole = bar0.floor();
        let number = whole as i64 + 1;
        if (bar0 - whole - 0.5).abs() < 1e-6 {
            format!("{number}½")
        } else {
            number.to_string()
        }
    }
    if length > 1.0 + 1e-6 {
        format!("{}–{}", fmt(start), fmt(start + length - 1.0))
    } else {
        fmt(start)
    }
}

fn stress_ascii(pattern: &str) -> String {
    pattern
        .chars()
        .map(|c| match c {
            '●' => '/',
            '○' => 'x',
            other => other,
        })
        .collect()
}

/// Detects AABB / ABAB / AAAA from scheme letters (`None` = unrhymed line).
pub fn detect_pattern(letters: &[Option<&str>]) -> Option<RhymePattern> {
    let n = letters.len();
    if n < 2 {
        return None;
    }
    let same =
        |a: usize, b: usize| matches!((letters[a], letters[b]), (Some(x), Some(y)) if x == y);
    if n >= 3 && (1..n).all(|i| same(i, i - 1)) {
        return Some(RhymePattern::Monorhyme);
    }
    // Couplets: lines (0,1), (2,3), … rhyme, neighbouring pairs differ.
    let pairs = n / 2;
    let couplet_hits = (0..pairs).filter(|&p| same(2 * p, 2 * p + 1)).count();
    let couplet_breaks = (1..pairs).filter(|&p| !same(2 * p - 1, 2 * p)).count();
    // Alternating: line i rhymes with i-2 but not with i-1.
    let alternating_hits = (2..n)
        .filter(|&i| same(i, i - 2) && !same(i, i - 1))
        .count();
    if n >= 3 && alternating_hits >= 1 && alternating_hits >= couplet_hits {
        return Some(RhymePattern::Alternating);
    }
    if couplet_hits >= 1 && couplet_hits == pairs && couplet_breaks == pairs.saturating_sub(1) {
        return Some(RhymePattern::Couplets);
    }
    None
}

/// Decides the rhyme partner of the line after `lines` under `pattern`.
fn rhyme_plan(lines: &[LineCraft], pattern: Option<RhymePattern>) -> RhymePlan {
    let n = lines.len();
    let partner = |index: usize| -> RhymePlan {
        match lines.get(index).and_then(|line| line.end_word.clone()) {
            Some(word) => RhymePlan::Partner { line: index, word },
            None => RhymePlan::Keep,
        }
    };
    match pattern {
        None => RhymePlan::Keep,
        Some(RhymePattern::Monorhyme) => partner(n - 1),
        Some(RhymePattern::Couplets) => {
            if n % 2 == 1 {
                partner(n - 1)
            } else {
                RhymePlan::NewRhyme
            }
        }
        Some(RhymePattern::Alternating) => {
            // Quatrains: lines 3 and 4 of a block answer lines 1 and 2.
            if n % 4 >= 2 {
                partner(n - 2)
            } else {
                RhymePlan::NewRhyme
            }
        }
    }
}

fn median(values: &mut [u32]) -> Option<u32> {
    if values.is_empty() {
        return None;
    }
    values.sort_unstable();
    let mid = values.len() / 2;
    Some(if values.len().is_multiple_of(2) {
        (values[mid - 1] + values[mid]).div_ceil(2)
    } else {
        values[mid]
    })
}

/// Tolerance that grows with the line length (±1 for short lines, ±2 for
/// long ones) and with how freely the writer varies line lengths.
fn tolerance_for(value: u32, recent: &[u32]) -> u32 {
    let base = if value >= 14 { 2 } else { 1 };
    let spread = match (recent.iter().max(), recent.iter().min()) {
        (Some(max), Some(min)) => max - min,
        _ => 0,
    };
    base.max((spread / 2).min(3))
}

/// Derives the syllable target of the next line (see module docs).
pub fn derive_target(
    lines: &[LineCraft],
    plan: &RhymePlan,
    grid_hint: Option<u32>,
) -> Option<SyllableTarget> {
    let recent: Vec<u32> = lines
        .iter()
        .rev()
        .filter(|line| line.syllables > 0)
        .take(4)
        .map(|line| line.syllables)
        .collect();
    if let RhymePlan::Partner { line, .. } = plan
        && let Some(partner) = lines.get(*line).filter(|l| l.syllables > 0)
    {
        return Some(SyllableTarget {
            value: partner.syllables,
            tolerance: tolerance_for(partner.syllables, &recent),
            basis: TargetBasis::RhymePartner(*line),
        });
    }
    if let Some(value) = median(&mut recent.clone()) {
        return Some(SyllableTarget {
            value,
            tolerance: tolerance_for(value, &recent),
            basis: TargetBasis::RecentLines,
        });
    }
    grid_hint.filter(|v| *v > 0).map(|value| SyllableTarget {
        value,
        tolerance: tolerance_for(value, &[]),
        basis: TargetBasis::Grid,
    })
}

const STOPWORDS_DE: &[&str] = &[
    "aber", "alle", "allem", "alles", "also", "auch", "auf", "aus", "bei", "bin", "bis", "bist",
    "das", "dass", "dein", "deine", "dem", "den", "denn", "der", "des", "die", "dich", "dir",
    "doch", "du", "durch", "ein", "eine", "einem", "einen", "einer", "er", "es", "für", "hab",
    "habe", "hat", "hier", "ich", "ihr", "im", "immer", "in", "ist", "ja", "jetzt", "kein",
    "keine", "mal", "man", "mehr", "mein", "meine", "mich", "mir", "mit", "nach", "nicht", "nie",
    "noch", "nur", "ob", "oder", "ohne", "schon", "sein", "sich", "sie", "sind", "so", "über",
    "um", "und", "uns", "unter", "vom", "von", "vor", "war", "was", "weil", "wenn", "wer", "wie",
    "wir", "wird", "wo", "zu", "zum", "zur",
];
const STOPWORDS_EN: &[&str] = &[
    "about", "after", "again", "all", "and", "are", "baby", "been", "but", "can", "could", "did",
    "don't", "down", "every", "for", "from", "gonna", "got", "had", "has", "have", "her", "here",
    "him", "his", "how", "i'm", "into", "it's", "just", "know", "like", "make", "more", "never",
    "not", "now", "off", "one", "only", "our", "out", "over", "she", "should", "some", "that",
    "the", "their", "them", "then", "there", "they", "this", "through", "too", "under", "until",
    "want", "was", "were", "what", "when", "where", "which", "while", "who", "will", "with",
    "would", "yeah", "you", "your",
];

fn is_stopword(language: SongLanguage, word: &str) -> bool {
    let list = match language {
        SongLanguage::De => STOPWORDS_DE,
        SongLanguage::En => STOPWORDS_EN,
    };
    list.contains(&word)
}

fn words_of(language: SongLanguage, line: &str) -> Vec<String> {
    tokenize::tokenize(language, line)
        .into_iter()
        .filter(|token| !token.adlib)
        .map(|token| token.text.to_owned())
        .collect()
}

fn first_letter(word: &str) -> Option<char> {
    word.chars()
        .next()
        .map(|c| c.to_lowercase().next().unwrap_or(c))
}

fn is_vowel(c: char) -> bool {
    "aeiouäöüy".contains(c)
}

/// Stylistic devices of the context lines (English, for the prompt).
pub fn detect_devices(
    language: SongLanguage,
    lines: &[LineCraft],
    internal_rhyme_lines: &[usize],
    multisyllabic_end: bool,
) -> Vec<String> {
    let mut devices = Vec::new();
    if !internal_rhyme_lines.is_empty() {
        let numbers: Vec<String> = internal_rhyme_lines
            .iter()
            .map(|l| (l + 1).to_string())
            .collect();
        devices.push(format!("internal rhymes (line {})", numbers.join(", ")));
    }
    if multisyllabic_end {
        devices.push("multisyllabic end rhymes (two or more rhyming syllables)".into());
    }
    // Alliteration: three content words in a line on the same consonant.
    for (index, line) in lines.iter().enumerate() {
        let words = words_of(language, &line.text);
        let mut counts: Vec<(char, usize)> = Vec::new();
        for word in &words {
            let lower = word.to_lowercase();
            if lower.chars().count() < 3 || is_stopword(language, &lower) {
                continue;
            }
            let Some(c) = first_letter(&lower).filter(|c| c.is_alphabetic() && !is_vowel(*c))
            else {
                continue;
            };
            match counts.iter_mut().find(|(k, _)| *k == c) {
                Some((_, n)) => *n += 1,
                None => counts.push((c, 1)),
            }
        }
        if let Some((c, _)) = counts.into_iter().find(|(_, n)| *n >= 3) {
            devices.push(format!("alliteration on “{c}” (line {})", index + 1));
            break;
        }
    }
    // Anaphora: consecutive lines starting with the same word.
    let firsts: Vec<Option<String>> = lines
        .iter()
        .map(|line| {
            words_of(language, &line.text)
                .first()
                .map(|w| w.to_lowercase())
        })
        .collect();
    if let Some(word) = firsts
        .windows(2)
        .find_map(|pair| match (&pair[0], &pair[1]) {
            (Some(a), Some(b)) if a == b => Some(a.clone()),
            _ => None,
        })
    {
        devices.push(format!("anaphora (lines start with “{word}”)"));
    }
    // Repetition: a line repeated verbatim (refrain).
    let normalized: Vec<String> = lines
        .iter()
        .map(|line| line.text.trim().to_lowercase())
        .filter(|text| !text.is_empty())
        .collect();
    if normalized
        .iter()
        .enumerate()
        .any(|(i, a)| normalized.iter().skip(i + 1).any(|b| a == b))
    {
        devices.push("a repeated line (refrain-like repetition)".into());
    }
    // Similes.
    let simile = lines.iter().any(|line| {
        let words: Vec<String> = words_of(language, &line.text)
            .iter()
            .map(|w| w.to_lowercase())
            .collect();
        match language {
            SongLanguage::De => {
                words.iter().any(|w| w == "wie")
                    || words.windows(2).any(|p| p[0] == "als" && p[1] == "ob")
            }
            SongLanguage::En => {
                words.iter().any(|w| w == "like")
                    || words
                        .windows(2)
                        .any(|p| p[0] == "as" && (p[1] == "if" || p[1] == "though"))
            }
        }
    });
    if simile {
        devices.push("similes / comparisons".into());
    }
    if lines.iter().any(|line| line.text.trim_end().ends_with('?')) {
        devices.push("questions".into());
    }
    devices
}

/// Content words that recur (or, in German, capitalised nouns) – the images
/// the text keeps returning to.
pub fn detect_motifs(language: SongLanguage, lines: &[LineCraft]) -> Vec<String> {
    let mut seen: Vec<(String, String, usize)> = Vec::new(); // (key, display, count)
    for line in lines {
        for (position, word) in words_of(language, &line.text).into_iter().enumerate() {
            let lower = word.to_lowercase();
            if lower.chars().count() < 4 || is_stopword(language, &lower) {
                continue;
            }
            let noun_like = language == SongLanguage::De
                && position > 0
                && word.chars().next().is_some_and(char::is_uppercase);
            match seen.iter_mut().find(|(key, _, _)| *key == lower) {
                Some((_, _, count)) => *count += 1 + usize::from(noun_like),
                None => seen.push((lower, word, 1 + usize::from(noun_like))),
            }
        }
    }
    seen.into_iter()
        .filter(|(_, _, count)| *count >= 2)
        .take(MAX_MOTIFS)
        .map(|(_, display, _)| display)
        .collect()
}

/// Analyses the request's context lines (see module docs).
pub fn analyze(request: &AiRunRequest) -> CraftAnalysis {
    let language = request.language;
    let texts: Vec<String> = request
        .context_lines
        .iter()
        .rev()
        .take(MAX_LINES)
        .rev()
        .cloned()
        .collect();
    let skipped = request.context_lines.len() - texts.len();
    let rhymes = engine().analyze_rhymes(language, &texts);

    let bars_per_line = request
        .bars_per_line
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(1.0);
    let beats_per_line = request
        .beats_per_bar
        .filter(|b| *b > 0)
        .map(|beats| f64::from(beats) * bars_per_line);
    let first_index = request.context_start_line.unwrap_or(0) as usize + skipped;
    let bar_of = |line_index: usize| {
        request.section_start_bar.map(|start| {
            bar_label(
                f64::from(start) + line_index as f64 * bars_per_line,
                bars_per_line,
            )
        })
    };

    let lines: Vec<LineCraft> = texts
        .iter()
        .enumerate()
        .map(|(i, text)| {
            let info = rhymes.lines.iter().find(|l| l.line as usize == i);
            let syllables = info.map_or(0, |l| l.syllables);
            LineCraft {
                text: text.clone(),
                bars: bar_of(first_index + i),
                syllables,
                per_beat: beats_per_line
                    .filter(|_| syllables > 0)
                    .map(|beats| f64::from(syllables) / beats),
                stress: info
                    .map(|l| stress_ascii(&l.stress_pattern))
                    .unwrap_or_default(),
                letter: info.and_then(|l| l.schema.clone()),
                end_word: words_of(language, text).last().cloned(),
            }
        })
        .collect();

    // Lines with words only, for pattern and partner detection.
    let worded: Vec<usize> = (0..lines.len())
        .filter(|&i| lines[i].syllables > 0)
        .collect();
    let letters: Vec<Option<&str>> = worded.iter().map(|&i| lines[i].letter.as_deref()).collect();
    let pattern = detect_pattern(&letters);
    let compact: Vec<LineCraft> = worded.iter().map(|&i| lines[i].clone()).collect();
    let rhyme = match rhyme_plan(&compact, pattern) {
        RhymePlan::Partner { line, word } => RhymePlan::Partner {
            line: worded[line],
            word,
        },
        other => other,
    };
    let scheme = (!worded.is_empty() && letters.iter().any(Option::is_some)).then(|| {
        letters
            .iter()
            .map(|l| l.unwrap_or("·"))
            .collect::<Vec<_>>()
            .join(" ")
    });

    let target = if matches!(request.task, AiTask::RhymesInContext) {
        None
    } else {
        derive_target(&lines, &rhyme, request.target_syllables)
    };

    let mut internal_lines: Vec<usize> = rhymes
        .spans
        .iter()
        .filter(|span| span.role == RhymeRole::Internal)
        .map(|span| span.line as usize)
        .collect();
    internal_lines.sort_unstable();
    internal_lines.dedup();
    let multisyllabic = rhymes
        .groups
        .iter()
        .any(|group| group.letter.is_some() && group.syllables >= 2);

    CraftAnalysis {
        devices: detect_devices(language, &lines, &internal_lines, multisyllabic),
        motifs: detect_motifs(language, &lines),
        next_bars: bar_of(first_index + texts.len()),
        beats_per_line,
        lines,
        scheme,
        pattern,
        rhyme,
        target,
    }
}

/// Renders the analysis for the user prompt (English, compact).
pub fn render(analysis: &CraftAnalysis) -> String {
    let mut out = String::new();
    if !analysis.lines.is_empty() {
        out.push_str(
            "Text so far, oldest first, each with [bars · syllables · syllables per beat · \
             stress (/ stressed, x unstressed) · rhyme letter]:\n",
        );
        for line in &analysis.lines {
            if line.syllables == 0 {
                out.push_str("- (rest bar)\n");
                continue;
            }
            let mut facts = Vec::new();
            if let Some(bars) = &line.bars {
                facts.push(format!("bar {bars}"));
            }
            facts.push(format!("{} syl", line.syllables));
            if let Some(per_beat) = line.per_beat {
                facts.push(format!("{per_beat:.1}/beat"));
            }
            if !line.stress.is_empty() {
                facts.push(line.stress.clone());
            }
            facts.push(line.letter.clone().unwrap_or_else(|| "·".into()));
            out.push_str(&format!("- [{}] {}\n", facts.join(" · "), line.text));
        }
        out.push('\n');
    }
    let mut notes = Vec::new();
    match (&analysis.pattern, &analysis.scheme) {
        (Some(pattern), _) => notes.push(format!("Rhyme scheme: {}", pattern.describe())),
        (None, Some(scheme)) => notes.push(format!("Rhyme letters so far: {scheme}")),
        _ => {}
    }
    if !analysis.devices.is_empty() {
        notes.push(format!(
            "Stylistic devices: {}",
            analysis.devices.join("; ")
        ));
    }
    if !analysis.motifs.is_empty() {
        notes.push(format!(
            "Recurring images and key words: {}",
            analysis.motifs.join(", ")
        ));
    }
    let mut next = Vec::new();
    if let Some(bars) = &analysis.next_bars {
        match analysis.beats_per_line {
            Some(beats) => next.push(format!("falls on bar {bars} ({beats} beats)")),
            None => next.push(format!("falls on bar {bars}")),
        }
    }
    match &analysis.rhyme {
        RhymePlan::Partner { line, word } => {
            next.push(format!("should rhyme with line {} (“{word}”)", line + 1));
        }
        RhymePlan::NewRhyme => next.push("opens a new rhyme sound".into()),
        RhymePlan::Keep => {}
    }
    if let Some(target) = &analysis.target {
        let why = match target.basis {
            TargetBasis::RhymePartner(line) => format!("like its rhyme partner, line {}", line + 1),
            TargetBasis::RecentLines => "like the recent lines".into(),
            TargetBasis::Grid => "from the beat's flow".into(),
        };
        next.push(format!(
            "about {} syllables ({}–{}, {why})",
            target.value,
            target.min(),
            target.max()
        ));
    }
    if !next.is_empty() {
        notes.push(format!("The new line {}", next.join(", ")));
    }
    if !notes.is_empty() {
        out.push_str(&notes.join("\n"));
        out.push_str("\n\n");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str, syllables: u32, letter: Option<&str>) -> LineCraft {
        LineCraft {
            text: text.into(),
            bars: None,
            syllables,
            per_beat: None,
            stress: String::new(),
            letter: letter.map(Into::into),
            end_word: text.split_whitespace().last().map(Into::into),
        }
    }

    #[test]
    fn bar_labels_follow_the_gutter() {
        assert_eq!(bar_label(8.0, 1.0), "9");
        assert_eq!(bar_label(8.0, 2.0), "9–10");
        assert_eq!(bar_label(8.5, 0.5), "9½");
        assert_eq!(bar_label(9.0, 0.5), "10");
    }

    #[test]
    fn patterns_are_recognised() {
        let a = Some("A");
        let b = Some("B");
        let c = Some("C");
        assert_eq!(detect_pattern(&[a, b, a]), Some(RhymePattern::Alternating));
        assert_eq!(
            detect_pattern(&[a, b, a, b]),
            Some(RhymePattern::Alternating)
        );
        assert_eq!(detect_pattern(&[a, a, b]), Some(RhymePattern::Couplets));
        assert_eq!(detect_pattern(&[a, a, b, b]), Some(RhymePattern::Couplets));
        assert_eq!(detect_pattern(&[a, a]), Some(RhymePattern::Couplets));
        assert_eq!(detect_pattern(&[a, a, a]), Some(RhymePattern::Monorhyme));
        assert_eq!(detect_pattern(&[a, b, c]), None);
        assert_eq!(detect_pattern(&[a]), None);
        assert_eq!(detect_pattern(&[None, None, None]), None);
    }

    #[test]
    fn alternating_scheme_rhymes_with_the_line_two_back() {
        let lines = vec![
            line("Die Nacht ist kalt und fern", 7, Some("A")),
            line("ich lauf durch leere Straßen", 8, Some("B")),
            line("ich hab dich trotzdem gern", 7, Some("A")),
        ];
        let plan = rhyme_plan(&lines, Some(RhymePattern::Alternating));
        assert_eq!(
            plan,
            RhymePlan::Partner {
                line: 1,
                word: "Straßen".into()
            }
        );
        let target = derive_target(&lines, &plan, Some(16)).unwrap();
        assert_eq!(target.value, 8, "partner length beats the grid hint");
        assert_eq!(target.basis, TargetBasis::RhymePartner(1));
    }

    #[test]
    fn closed_couplet_opens_a_new_rhyme_and_uses_recent_lengths() {
        let lines = vec![
            line("eins zwei drei vier", 10, Some("A")),
            line("hier und jetzt bei mir", 12, Some("A")),
        ];
        let plan = rhyme_plan(&lines, Some(RhymePattern::Couplets));
        assert_eq!(plan, RhymePlan::NewRhyme);
        let target = derive_target(&lines, &plan, None).unwrap();
        assert_eq!(target.value, 11);
        assert_eq!(target.basis, TargetBasis::RecentLines);
        assert_eq!((target.min(), target.max()), (10, 12));
    }

    #[test]
    fn target_falls_back_to_the_grid_and_widens_with_free_lengths() {
        assert_eq!(
            derive_target(&[], &RhymePlan::Keep, Some(12)),
            Some(SyllableTarget {
                value: 12,
                tolerance: 1,
                basis: TargetBasis::Grid
            })
        );
        assert_eq!(derive_target(&[], &RhymePlan::Keep, None), None);
        let free = vec![
            line("a", 6, None),
            line("b", 14, None),
            line("c", 9, None),
            line("d", 11, None),
        ];
        let target = derive_target(&free, &RhymePlan::Keep, None).unwrap();
        assert_eq!(target.value, 10);
        assert_eq!(target.tolerance, 3, "spread 8 → ±3 (capped)");
    }

    #[test]
    fn devices_and_motifs_are_found() {
        let lines = vec![
            line("Ich sehe Sterne still und stumm", 0, None),
            line("Ich warte wie ein Schatten auf das Licht", 0, None),
            line("Ich warte wie ein Schatten auf das Licht", 0, None),
            line("Wo bist du jetzt im Licht?", 0, None),
        ];
        let devices = detect_devices(SongLanguage::De, &lines, &[1], true);
        let all = devices.join(" | ");
        assert!(all.contains("internal rhymes (line 2)"), "{all}");
        assert!(all.contains("multisyllabic"), "{all}");
        assert!(all.contains("alliteration on “s”"), "{all}");
        assert!(all.contains("anaphora (lines start with “ich”)"), "{all}");
        assert!(all.contains("repeated line"), "{all}");
        assert!(all.contains("similes"), "{all}");
        assert!(all.contains("questions"), "{all}");
        let motifs = detect_motifs(SongLanguage::De, &lines);
        assert!(motifs.contains(&"Licht".to_owned()), "{motifs:?}");
        assert!(motifs.contains(&"Schatten".to_owned()), "{motifs:?}");
        assert!(!motifs.iter().any(|m| m.eq_ignore_ascii_case("ich")));
    }

    #[test]
    fn english_similes_and_stopwords() {
        let lines = vec![
            line("I run like thunder through the rain", 0, None),
            line("the rain keeps falling down again", 0, None),
        ];
        let devices = detect_devices(SongLanguage::En, &lines, &[], false);
        assert!(devices.iter().any(|d| d.contains("similes")), "{devices:?}");
        assert_eq!(
            detect_motifs(SongLanguage::En, &lines),
            vec!["rain".to_owned()]
        );
    }

    #[test]
    fn analysis_uses_bars_syllables_and_partner_from_the_engine() {
        let request = AiRunRequest {
            task: AiTask::NextLine,
            language: SongLanguage::De,
            context_lines: vec![
                "Die Nacht ist kalt und fern".into(),
                "ich laufe durch die leere Stadt".into(),
                "doch hab ich dich so gern".into(),
            ],
            section_start_bar: Some(8),
            bars_per_line: Some(1.0),
            beats_per_bar: Some(4),
            context_start_line: Some(0),
            target_syllables: Some(16),
            rhyme_target: Some("gern".into()),
            ..AiRunRequest::default()
        };
        let analysis = analyze(&request);
        assert_eq!(analysis.lines.len(), 3);
        assert_eq!(analysis.lines[0].bars.as_deref(), Some("9"));
        assert_eq!(analysis.next_bars.as_deref(), Some("12"));
        assert_eq!(analysis.beats_per_line, Some(4.0));
        assert!(analysis.lines.iter().all(|l| l.syllables > 0));
        assert!(analysis.lines[0].per_beat.is_some());
        assert_eq!(analysis.pattern, Some(RhymePattern::Alternating));
        assert_eq!(analysis.rhyme_target(&request), Some("Stadt"));
        let target = analysis.target.unwrap();
        assert_eq!(target.value, analysis.lines[1].syllables);
        let text = render(&analysis);
        assert!(text.contains("[bar 9 · "), "{text}");
        assert!(text.contains("ABAB"), "{text}");
        assert!(
            text.contains("should rhyme with line 2 (“Stadt”)"),
            "{text}"
        );
        assert!(text.contains("falls on bar 12 (4 beats)"), "{text}");
    }

    #[test]
    fn rhymes_in_context_has_no_syllable_target() {
        let request = AiRunRequest {
            task: AiTask::RhymesInContext,
            context_lines: vec!["Die Nacht ist kalt und fern".into()],
            target_syllables: Some(12),
            ..AiRunRequest::default()
        };
        assert_eq!(analyze(&request).target, None);
    }

    #[test]
    fn empty_context_keeps_the_request_rhyme_target_and_grid_target() {
        let request = AiRunRequest {
            target_syllables: Some(9),
            rhyme_target: Some("Licht".into()),
            ..AiRunRequest::default()
        };
        let analysis = analyze(&request);
        assert!(analysis.lines.is_empty());
        assert_eq!(analysis.rhyme_target(&request), Some("Licht"));
        assert_eq!(analysis.target.map(|t| t.basis), Some(TargetBasis::Grid));
        assert_eq!(
            render(&analysis),
            "The new line about 9 syllables (8–10, from the beat's flow)\n\n"
        );
    }
}
