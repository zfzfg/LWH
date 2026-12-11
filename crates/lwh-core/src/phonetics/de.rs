//! Rule-based German grapheme-to-phoneme conversion (plan S10, D15).
//!
//! Pipeline: hand-written lexicon (loanwords, irregular stress) → prefix
//! detection (unstressed be-/ge-/ver-/zer-/er-/ent-/emp-, stressed separable
//! prefixes) → grapheme segmentation (sch, ch, ck, ie, ei, eu, Dehnungs-h …)
//! → stress (stem-initial, stressed loan suffixes) → phonemes (vowel length
//! from doubled consonants/open syllables, ç/x, Auslautverhärtung, -ig,
//! vocalized r, ə/ɐ in unstressed syllables).
//!
//! Syllable counts follow the written syllables a rapper counts („Fa·mi·li·e“,
//! „Na·ti·on“), which is also what the hyphenation display shows.

use super::inventory::{Ph, Pron, Stress};
use super::lexicon::de_lookup;

/// Unstressed (inseparable) prefixes.
const UNSTRESSED_PREFIXES: &[&str] = &["emp", "ent", "ver", "zer", "be", "ge", "er"];
/// Stressed (separable) prefixes: stem-initial rules (sp/st → ʃp/ʃt) apply after them.
const SEPARABLE_PREFIXES: &[&str] = &[
    "zurück", "durch", "unter", "über", "nach", "auf", "aus", "bei", "ein", "mit", "vor", "weg",
    "ab", "an", "um", "zu",
];
/// Words that start like a prefix but are not prefixed.
const NOT_PREFIXED: &[&str] = &[
    "gehen",
    "geht",
    "gehst",
    "gehe",
    "gehend",
    "geben",
    "gebe",
    "gebt",
    "gegen",
    "gern",
    "gerne",
    "gestern",
    "gelb",
    "geld",
    "gelder",
    "gelten",
    "gene",
    "genie",
    "besen",
    "beten",
    "betet",
    "bett",
    "betten",
    "besser",
    "bessere",
    "besseren",
    "besten",
    "beste",
    "bester",
    "bestes",
    "berg",
    "berge",
    "bergen",
    "beere",
    "beeren",
    "beet",
    "becher",
    "beben",
    "ernte",
    "ernten",
    "erste",
    "ersten",
    "erster",
    "erstes",
    "erben",
    "erbse",
    "erika",
    "verse",
    "versen",
    "zeremonie",
    "abend",
    "abende",
    "abenden",
    "abends",
    "aber",
    "anders",
    "andere",
    "anderen",
    "anderer",
    "anderes",
    "angel",
    "angeln",
    "angst",
    "anna",
    "auge",
    "augen",
    "ausser",
    "außer",
    "außen",
    "einer",
    "eine",
    "einen",
    "einem",
    "eines",
    "einig",
    "einige",
    "einigen",
    "einsam",
    "einfach",
    "mitte",
    "mittel",
    "mittag",
    "mitten",
    "vorne",
    "vorher",
    "zucker",
    "zunge",
    "zungen",
    "unten",
    "unter",
    "ubers",
    "auto",
    "autos",
    "autor",
    "nacht",
    "nachts",
    "nachbar",
    "umso",
    "bein",
    "beine",
    "beinen",
    "beil",
    "beige",
    "geist",
    "geister",
    "geil",
    "geile",
    "geilen",
    "geiz",
    "abel",
    "ader",
    "adern",
    "anis",
    "anton",
];

/// Stressed loan suffixes: (suffix, offset of the stressed nucleus counted
/// from the last nucleus, minimum nuclei of the word).
const STRESSED_SUFFIXES: &[(&str, usize, usize)] = &[
    ("ierungen", 2, 3),
    ("ierung", 1, 3),
    ("ierten", 1, 3),
    ("ierter", 1, 3),
    ("ierte", 1, 3),
    ("ieren", 1, 3),
    ("ierst", 0, 2),
    ("iert", 0, 2),
    ("itäten", 1, 3),
    ("ität", 0, 2),
    ("ionen", 1, 3),
    ("ion", 0, 2),
    ("ismus", 1, 3),
    ("isten", 1, 3),
    ("ist", 0, 2),
    ("anten", 1, 3),
    ("enten", 1, 3),
    ("ant", 0, 2),
    ("ent", 0, 2),
    ("anz", 0, 2),
    ("enz", 0, 2),
    ("ier", 0, 2),
    ("eur", 0, 2),
    ("ös", 0, 2),
    ("ell", 0, 2),
    ("ur", 0, 2),
    ("ee", 0, 2),
    ("ei", 0, 2),
    ("ie", 0, 2),
    ("on", 0, 3),
    ("al", 0, 3),
    ("at", 0, 3),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum G {
    /// Vowel grapheme (nucleus).
    V,
    /// Consonant grapheme.
    C,
}

#[derive(Debug, Clone)]
struct Grapheme {
    text: String,
    g: G,
    /// First grapheme of a morpheme (word start or after a detected prefix).
    morpheme_start: bool,
    /// Belongs to an unstressed prefix.
    in_prefix: bool,
}

fn is_vowel_char(c: char) -> bool {
    matches!(
        c,
        'a' | 'e' | 'i' | 'o' | 'u' | 'ä' | 'ö' | 'ü' | 'y' | 'é' | 'è' | 'ê' | 'á' | 'à'
    )
}

fn starts(w: &[char], i: usize, s: &str) -> bool {
    let n = s.chars().count();
    w.get(i..i + n)
        .is_some_and(|slice| slice.iter().copied().eq(s.chars()))
}

/// Whether the rest of the word from `i` is an unstressed ending after a
/// Dehnungs-h („-e“, „-en“, „-er“, „-el“ …), so the h only lengthens.
fn weak_ending(w: &[char], i: usize) -> bool {
    let rest: String = w[i..].iter().collect();
    matches!(
        rest.as_str(),
        "e" | "en"
            | "er"
            | "el"
            | "em"
            | "es"
            | "et"
            | "est"
            | "end"
            | "ens"
            | "ern"
            | "ere"
            | "eren"
            | "erer"
            | "ung"
            | "ungen"
    )
}

/// Splits `w` (lowercase chars) into graphemes.
fn segment(w: &[char], morpheme_offset: bool, in_prefix: bool, out: &mut Vec<Grapheme>) {
    let n = w.len();
    let has_vowel_before = |i: usize| w[..i].iter().any(|&c| is_vowel_char(c));
    let mut i = 0usize;
    let mut first = true;
    while i < n {
        let c = w[i];
        let push = |out: &mut Vec<Grapheme>, len: usize, g: G, first: bool| {
            out.push(Grapheme {
                text: w[i..i + len].iter().collect(),
                g,
                morpheme_start: first && morpheme_offset,
                in_prefix,
            });
        };
        // Yacht, Yoga: a leading y before a vowel is a consonant.
        let consonant_y = c == 'y' && i == 0 && w.get(1).is_some_and(|&n| is_vowel_char(n));
        let ieh = starts(w, i, "ieh")
            && (i + 3 == n || !is_vowel_char(w[i + 3]) || weak_ending(w, i + 3));
        let digraph = [
            "ei", "ai", "ey", "ay", "eu", "äu", "au", "ou", "aa", "ee", "oo",
        ]
        .iter()
        .any(|d| starts(w, i, d));
        // Dehnungs-h: Bahn, Ruhe, gehen.
        let dehnungs_h = w.get(i + 1) == Some(&'h')
            && c != 'y'
            && (i + 2 == n || !is_vowel_char(w[i + 2]) || weak_ending(w, i + 2));
        // Mu·se·um, Ju·bi·lä·um.
        let hiatus_eum =
            (starts(w, i, "eu") || starts(w, i, "äu")) && i + 3 == n && w[i + 2] == 'm';
        let len_v: Option<usize> = if !is_vowel_char(c) || consonant_y {
            None
        } else if starts(w, i, "eau") || ieh {
            Some(3)
        } else if starts(w, i, "ie") {
            // Latin -ie/-ien after l or n (Fa·mi·li·e, I·ta·li·en) and -ien
            // after another vowel earlier in the word (Stu·di·en) are two nuclei.
            let tail_e = i + 2 == n;
            let tail_en = i + 3 == n && w[i + 2] == 'n';
            let after_ln = i > 0 && matches!(w[i - 1], 'l' | 'n');
            // Pa·ti·ent, Kli·ent, Quo·ti·ent.
            let tail_ent = i + 4 == n
                && w[i + 2] == 'n'
                && w[i + 3] == 't'
                && i > 0
                && matches!(w[i - 1], 't' | 'l');
            let latin = has_vowel_before(i) && ((tail_e && after_ln) || tail_en || tail_ent);
            if latin { Some(1) } else { Some(2) }
        } else if hiatus_eum {
            Some(1)
        } else if digraph || dehnungs_h {
            Some(2)
        } else {
            Some(1)
        };
        if let Some(len) = len_v {
            push(out, len, G::V, first);
            i += len;
            first = false;
            continue;
        }
        let len_c = [
            "tsch", "sch", "chs", "ch", "ck", "ph", "th", "rh", "dt", "tz", "pf", "qu", "ng", "ss",
        ]
        .iter()
        .find(|d| starts(w, i, d))
        .map(|d| d.chars().count())
        .unwrap_or_else(|| {
            if w.get(i + 1) == Some(&c) && !is_vowel_char(c) {
                2 // doubled consonant
            } else {
                1
            }
        });
        push(out, len_c, G::C, first);
        i += len_c;
        first = false;
    }
}

/// Detects a prefix: `(length, stressed)`.
fn detect_prefix(word: &str) -> Option<(usize, bool)> {
    if NOT_PREFIXED.contains(&word) {
        return None;
    }
    let chars: Vec<char> = word.chars().collect();
    let check = |p: &str| -> bool {
        let plen = p.chars().count();
        if !word.starts_with(p) || chars.len() < plen + 3 {
            return false;
        }
        let rest = &chars[plen..];
        if !rest.iter().any(|&c| is_vowel_char(c)) {
            return false;
        }
        // be/ge + i/u would form a diphthong (Geist, Beule): not a prefix.
        if p.ends_with('e') && matches!(rest[0], 'i' | 'u') {
            return false;
        }
        // A doubled consonant right after the prefix belongs to the stem (besser).
        !(rest.len() > 1 && rest[0] == rest[1] && !is_vowel_char(rest[0]))
    };
    UNSTRESSED_PREFIXES
        .iter()
        .find(|p| check(p))
        .map(|p| (p.chars().count(), false))
        .or_else(|| {
            SEPARABLE_PREFIXES
                .iter()
                .find(|p| check(p))
                .map(|p| (p.chars().count(), true))
        })
}

/// Pronunciation of a normalized (lowercase) German word and whether it came
/// from the lexicon (directly or as an inflected lexicon stem).
pub fn pronounce(word: &str) -> Option<(Pron, bool)> {
    let word: String = word.chars().filter(|c| c.is_alphabetic()).collect();
    if word.is_empty() {
        return None;
    }
    if let Some(pron) = de_lookup(&word).or_else(|| lexicon_inflection(&word)) {
        return Some((pron, true));
    }
    rules(&word).map(|p| (p, false))
}

/// Converts a normalized German word (lexicon first, then rules).
pub fn g2p(word: &str) -> Option<Pron> {
    pronounce(word).map(|(p, _)| p)
}

fn rules(word: &str) -> Option<Pron> {
    let word = word.to_owned();
    let chars: Vec<char> = word.chars().collect();
    let mut graphemes = Vec::new();
    let prefix = detect_prefix(&word);
    match prefix {
        Some((len, stressed)) => {
            segment(&chars[..len], true, !stressed, &mut graphemes);
            segment(&chars[len..], true, false, &mut graphemes);
        }
        None => segment(&chars, true, false, &mut graphemes),
    }
    let nuclei: Vec<usize> = graphemes
        .iter()
        .enumerate()
        .filter(|(_, g)| g.g == G::V)
        .map(|(i, _)| i)
        .collect();
    if nuclei.is_empty() {
        return None;
    }
    let stressed = stressed_nucleus(&word, &graphemes, &nuclei);
    Some(phonemes(&graphemes, &nuclei, stressed))
}

/// A lexicon stem plus a regular inflection ending („Beats“, „chillen“).
fn lexicon_inflection(word: &str) -> Option<Pron> {
    const ENDINGS: &[(&str, &[&str])] = &[
        ("s", &["s"]),
        ("es", &["ə", "s"]),
        ("n", &["n"]),
        ("en", &["ə", "n"]),
        ("e", &["ə"]),
        ("er", &["ɐ"]),
        ("ern", &["ɐ", "n"]),
        ("em", &["ə", "m"]),
        ("st", &["s", "t"]),
        ("t", &["t"]),
        ("te", &["t", "ə"]),
        ("ten", &["t", "ə", "n"]),
    ];
    for (ending, phones) in ENDINGS {
        let Some(stem) = word.strip_suffix(ending) else {
            continue;
        };
        if stem.chars().count() < 3 {
            continue;
        }
        if let Some(mut pron) = de_lookup(stem) {
            for p in *phones {
                let ph = Ph::sym(p);
                if ph.is_vowel() {
                    pron.stress.push(Stress::None);
                }
                pron.phones.push(ph);
            }
            pron.breaks.clear();
            return Some(pron);
        }
    }
    None
}

fn stressed_nucleus(word: &str, graphemes: &[Grapheme], nuclei: &[usize]) -> usize {
    let first_stem = nuclei
        .iter()
        .position(|&i| !graphemes[i].in_prefix)
        .unwrap_or(0);
    let stem_nuclei = nuclei.len() - first_stem;
    // Latin -i·e/-i·en (Fa·ˈmi·li·e, I·ˈta·li·en): stress before the i.
    let k = nuclei.len();
    if k >= 3
        && graphemes[nuclei[k - 1]].text == "e"
        && graphemes[nuclei[k - 2]].text == "i"
        && nuclei[k - 1] == nuclei[k - 2] + 1
        && (word.ends_with("ie") || word.ends_with("ien"))
        && k - 3 >= first_stem
    {
        return k - 3;
    }
    for (suffix, from_last, min_nuclei) in STRESSED_SUFFIXES {
        if word.ends_with(suffix) && stem_nuclei >= *min_nuclei {
            let target = nuclei.len() - 1 - from_last;
            // -ie only when it is one long nucleus (Melodie), not Latin -i·e.
            if *suffix == "ie" && graphemes[nuclei[nuclei.len() - 1]].text != "ie" {
                continue;
            }
            if target >= first_stem {
                return target;
            }
        }
    }
    first_stem
}

fn ph(out: &mut Vec<Ph>, symbols: &[&str]) {
    out.extend(symbols.iter().map(|s| Ph::sym(s)));
}

/// Whether the vowel grapheme at `i` is followed by a closing consonant
/// cluster (short vowel) rather than an open syllable (long vowel).
fn closed(graphemes: &[Grapheme], i: usize) -> bool {
    let Some(next) = graphemes.get(i + 1) else {
        return false; // word-final vowel: open
    };
    if next.g == G::V {
        return false;
    }
    let t = next.text.as_str();
    if matches!(t, "ß" | "h") {
        return false;
    }
    let doubled = t.chars().count() == 2 && t.chars().next() == t.chars().nth(1);
    if doubled
        || matches!(
            t,
            "ck" | "tz" | "sch" | "tsch" | "ch" | "chs" | "x" | "ng" | "pf" | "dt" | "ss"
        )
    {
        return true;
    }
    match graphemes.get(i + 2) {
        // Single consonant at the word end: long in content words (Tag, gut).
        None => false,
        Some(after) if after.g == G::V => false,
        // Consonant + l/r onset keeps the syllable open (Adler, Zebra).
        Some(after) => {
            !(after.text == "l" || after.text == "r") || matches!(t, "l" | "r" | "m" | "n")
        }
    }
}

/// Short monosyllables that the open/closed rule would lengthen.
const SHORT_WORDS: &[&str] = &[
    "an", "am", "ab", "as", "bis", "das", "des", "es", "hat", "im", "in", "man", "mit", "ob", "um",
    "von", "was", "weg", "bin", "hin", "zum", "un", "ins", "ums", "ich", "dich", "mich", "sich",
    "doch", "noch", "bus", "plus", "fit", "top", "hit", "chef", "job", "pop", "rap",
];

fn phonemes(graphemes: &[Grapheme], nuclei: &[usize], stressed: usize) -> Pron {
    let word: String = graphemes.iter().map(|g| g.text.as_str()).collect();
    let short_word = SHORT_WORDS.contains(&word.as_str());
    let mut out: Vec<Ph> = Vec::new();
    let mut stress: Vec<Stress> = Vec::new();
    let last = graphemes.len() - 1;
    let prev_vowel_text = |i: usize| -> Option<&str> {
        graphemes[..i]
            .iter()
            .rev()
            .find(|g| g.g == G::V)
            .map(|g| g.text.as_str())
    };
    for (i, gr) in graphemes.iter().enumerate() {
        let t = gr.text.as_str();
        let next = graphemes.get(i + 1);
        let next_is_vowel = next.is_some_and(|n| n.g == G::V);
        let at_end = i == last;
        match gr.g {
            G::V => {
                let k = nuclei.iter().position(|&n| n == i).unwrap_or(0);
                let is_stressed = k == stressed;
                stress.push(if is_stressed {
                    Stress::Primary
                } else {
                    Stress::None
                });
                let is_closed = closed(graphemes, i);
                let long = is_stressed && !is_closed && !short_word;
                // Unstressed vowels with a coda are lax (König → ɪ), open ones tense.
                let has_coda = next.is_some_and(|n| n.g == G::C)
                    && !graphemes.get(i + 2).is_some_and(|g| g.g == G::V);
                let lax = is_stressed || has_coda;
                // Unstressed e + r in the coda: vocalized ɐ (Feuer, Lehrer, verstehen).
                let r_coda = next.is_some_and(|n| n.text == "r" || n.text == "rr")
                    && !graphemes.get(i + 2).is_some_and(|g| g.g == G::V);
                let sym: &str = match t {
                    "ie" | "ieh" | "ih" => "iː",
                    "ei" | "ai" | "ey" | "ay" => "aɪ",
                    "eu" | "äu" => "ɔʏ",
                    "au" => "aʊ",
                    "ou" => "uː",
                    "eau" => "oː",
                    "aa" | "ah" => "aː",
                    "ee" | "eh" => "eː",
                    "oo" | "oh" => "oː",
                    "uh" => "uː",
                    "äh" => "ɛː",
                    "öh" => "øː",
                    "üh" => "yː",
                    "e" | "é" | "è" | "ê" if !is_stressed => {
                        let word_initial = k == 0 && nuclei.len() > 1;
                        if gr.in_prefix {
                            // ver-, er-, ent-: ɛ in a closed prefix; be-, ge-: ə.
                            if next.is_some_and(|n| n.in_prefix) {
                                "ɛ"
                            } else {
                                "ə"
                            }
                        } else if r_coda && !word_initial {
                            "ɐ"
                        } else if word_initial {
                            "ɛ"
                        } else {
                            "ə"
                        }
                    }
                    "e" | "é" | "è" | "ê" => {
                        if long {
                            "eː"
                        } else {
                            "ɛ"
                        }
                    }
                    "a" | "á" | "à" => {
                        if long {
                            "aː"
                        } else {
                            "a"
                        }
                    }
                    "i" => {
                        if long {
                            "iː"
                        } else if lax {
                            "ɪ"
                        } else {
                            "i"
                        }
                    }
                    "o" => {
                        if long {
                            "oː"
                        } else if lax {
                            "ɔ"
                        } else {
                            "o"
                        }
                    }
                    "u" => {
                        if long {
                            "uː"
                        } else if lax {
                            "ʊ"
                        } else {
                            "u"
                        }
                    }
                    "ä" => {
                        if long {
                            "ɛː"
                        } else {
                            "ɛ"
                        }
                    }
                    "ö" => {
                        if long {
                            "øː"
                        } else if lax {
                            "œ"
                        } else {
                            "ø"
                        }
                    }
                    "ü" => {
                        if long {
                            "yː"
                        } else if lax {
                            "ʏ"
                        } else {
                            "y"
                        }
                    }
                    "y" => {
                        if at_end && nuclei.len() > 1 {
                            "i" // Party, Baby
                        } else if long {
                            "yː"
                        } else {
                            "ʏ"
                        }
                    }
                    _ => "ə",
                };
                ph(&mut out, &[sym]);
            }
            G::C => {
                let prev_vowel = prev_vowel_text(i);
                let back = prev_vowel.is_some_and(|v| {
                    matches!(v, "a" | "o" | "u" | "au" | "aa" | "ah" | "oh" | "uh" | "oo")
                });
                // Final devoicing: before the end or another obstruent.
                let devoice = at_end
                    || next.is_some_and(|n| {
                        n.g == G::C
                            && !matches!(
                                n.text.as_str(),
                                "l" | "r" | "n" | "m" | "j" | "w" | "ll" | "rr" | "nn"
                            )
                    });
                let next_text = next.map(|n| n.text.as_str()).unwrap_or("");
                match t {
                    "tsch" => ph(&mut out, &["tʃ"]),
                    "sch" => ph(&mut out, &["ʃ"]),
                    "chs" => ph(&mut out, &["k", "s"]),
                    "ch" => {
                        if prev_vowel.is_none() {
                            let after = next_text.chars().next();
                            if matches!(after, Some('e' | 'i')) {
                                ph(&mut out, &["ʃ"]);
                            } else {
                                ph(&mut out, &["k"]);
                            }
                        } else if back && !out.last().is_some_and(|p| !p.is_vowel()) {
                            ph(&mut out, &["x"]);
                        } else {
                            ph(&mut out, &["ç"]);
                        }
                    }
                    "ck" | "kk" | "k" => ph(&mut out, &["k"]),
                    "ph" | "ff" | "f" => ph(&mut out, &["f"]),
                    "th" | "tt" | "dt" => ph(&mut out, &["t"]),
                    "t" => {
                        let rest: String =
                            graphemes[i + 1..].iter().map(|g| g.text.as_str()).collect();
                        let latin = i > 0
                            && [
                                "on", "onen", "ell", "elle", "ellen", "al", "ale", "alen", "ent",
                                "enten", "ös", "öse",
                            ]
                            .iter()
                            .any(|s| rest.strip_prefix('i') == Some(s));
                        ph(&mut out, &[if latin { "ts" } else { "t" }]);
                    }
                    "rh" | "rr" | "r" => {
                        let r_vowel_after = next_is_vowel;
                        if r_vowel_after {
                            ph(&mut out, &["ʁ"]);
                        } else if out.last().is_some_and(|p| p.symbol() == "ɐ") {
                            // already vocalized into the -er vowel
                        } else if prev_vowel.is_some() && out.last().is_some_and(|p| p.is_vowel()) {
                            ph(&mut out, &["ɐ̯"]);
                        } else {
                            ph(&mut out, &["ʁ"]);
                        }
                    }
                    "tz" | "z" | "zz" => ph(&mut out, &["ts"]),
                    "pf" => ph(&mut out, &["pf"]),
                    "qu" => ph(&mut out, &["k", "v"]),
                    "ng" => ph(&mut out, &["ŋ"]),
                    "n" | "nn" => {
                        let before_k = next_text.starts_with('k') || next_text == "ck";
                        ph(
                            &mut out,
                            &[if before_k && !next.is_some_and(|n| n.morpheme_start) {
                                "ŋ"
                            } else {
                                "n"
                            }],
                        );
                    }
                    "ss" | "ß" => ph(&mut out, &["s"]),
                    "s" => {
                        let morpheme_initial = gr.morpheme_start || i == 0;
                        if morpheme_initial && matches!(next_text, "p" | "t") {
                            ph(&mut out, &["ʃ"]);
                        } else if next_is_vowel
                            && (morpheme_initial
                                || out.last().is_some_and(|p| {
                                    p.is_vowel()
                                        || matches!(p.symbol(), "l" | "m" | "n" | "ʁ" | "ɐ̯")
                                }))
                        {
                            ph(&mut out, &["z"]);
                        } else {
                            ph(&mut out, &["s"]);
                        }
                    }
                    "b" | "bb" => ph(&mut out, &[if devoice { "p" } else { "b" }]),
                    "d" | "dd" => ph(&mut out, &[if devoice { "t" } else { "d" }]),
                    "g" | "gg" => {
                        let ig = prev_vowel == Some("i")
                            && graphemes
                                .get(i.wrapping_sub(1))
                                .is_some_and(|g| g.g == G::V && g.text == "i")
                            && devoice
                            && nuclei.len() > 1
                            && !gr.morpheme_start;
                        if ig {
                            ph(&mut out, &["ç"]);
                        } else {
                            ph(&mut out, &[if devoice { "k" } else { "ɡ" }]);
                        }
                    }
                    "v" => {
                        let between = i > 0 && next_is_vowel && graphemes[i - 1].g == G::V;
                        ph(&mut out, &[if between { "v" } else { "f" }]);
                    }
                    "w" | "ww" => ph(&mut out, &["v"]),
                    "j" => ph(&mut out, &["j"]),
                    "y" => ph(&mut out, &["j"]),
                    "x" => ph(&mut out, &["k", "s"]),
                    "c" | "cc" => {
                        let soft = matches!(next_text.chars().next(), Some('e' | 'i' | 'ä' | 'y'));
                        ph(&mut out, &[if soft { "ts" } else { "k" }]);
                    }
                    "h" => ph(&mut out, &["h"]),
                    "l" | "ll" => ph(&mut out, &["l"]),
                    "m" | "mm" => ph(&mut out, &["m"]),
                    "p" | "pp" => ph(&mut out, &["p"]),
                    _ => {
                        // Doubled or unknown letters: map the first letter.
                        let first: String = t.chars().take(1).collect();
                        if let Some(p) = Ph::from_symbol(&first) {
                            if p.is_vowel() {
                                // Letters like æ/ø segment as consonants but
                                // sound as vowels: keep one unstressed entry
                                // per nucleus so stress stays aligned.
                                stress.push(Stress::None);
                            }
                            out.push(p);
                        }
                    }
                }
            }
        }
    }
    let mut pron = Pron {
        phones: out,
        stress,
        breaks: Vec::new(),
    };
    pron.normalize_stress(stressed);
    pron
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonetics::syllabify::syllabify;
    use crate::project::SongLanguage;

    fn ipa(word: &str) -> String {
        let pron = g2p(word).unwrap();
        pron.to_ipa(&syllabify(SongLanguage::De, &pron))
    }

    #[test]
    fn core_rules() {
        assert_eq!(ipa("regen"), "ˈʁeː.ɡən");
        assert_eq!(ipa("segen"), "ˈzeː.ɡən");
        assert_eq!(ipa("nacht"), "naxt");
        assert_eq!(ipa("licht"), "lɪçt");
        assert_eq!(ipa("tag"), "taːk");
        assert_eq!(ipa("könig"), "ˈkøː.nɪç");
        assert_eq!(ipa("feuer"), "ˈfɔʏ.ɐ");
        assert_eq!(ipa("stadt"), "ʃtat");
        assert_eq!(ipa("schritte"), "ˈʃʁɪ.tə");
        assert_eq!(ipa("verstehen"), "fɛɐ̯.ˈʃteː.ən");
        assert_eq!(ipa("nation"), "na.tsi.ˈoːn");
        assert_eq!(ipa("musik"), "mu.ˈziːk");
        assert_eq!(ipa("familie"), "fa.ˈmiː.li.ə");
        assert_eq!(ipa("italien"), "i.ˈtaː.li.ən");
        assert_eq!(ipa("polizei"), "po.li.ˈtsaɪ");
        assert_eq!(ipa("beobachten"), "bə.ˈoː.bax.tən");
    }

    #[test]
    fn unknown_vowel_letters_keep_stress_aligned() {
        // æ segments as a consonant grapheme but sounds as a vowel phone;
        // the nucleus must still carry its own (unstressed) stress entry,
        // or stress shifts onto the wrong syllable.
        let pron = g2p("æon").unwrap();
        assert_eq!(pron.stress, [Stress::None, Stress::Primary]);
        assert_eq!(pron.stress.len(), pron.syllable_count());
        for word in ["søren", "åse", "regen", "café"] {
            let pron = g2p(word).unwrap();
            assert_eq!(pron.stress.len(), pron.syllable_count(), "{word}");
        }
    }
}
