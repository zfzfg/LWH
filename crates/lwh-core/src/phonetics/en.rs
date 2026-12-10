//! English pronunciation (plan S10, D15): CMUdict first, then the lexicon
//! stem of a regular inflection or g-dropping („rollin'“ → rolling), then
//! letter-to-sound rules for unknown words (slang, names).

use super::inventory::{Ph, Pron, Stress};
use super::lexicon::cmu_lookup;

/// Pronunciation of a normalized English word and whether it came from the lexicon.
pub fn pronounce(word: &str) -> Option<(Pron, bool)> {
    let key: String = word
        .chars()
        .filter(|c| c.is_ascii_alphabetic() || *c == '\'')
        .collect();
    if key.is_empty() {
        return None;
    }
    if let Some(pron) = cmu_lookup(&key) {
        return Some((pron, true));
    }
    let bare = key.trim_matches('\'');
    if let Some(pron) = cmu_lookup(bare) {
        return Some((pron, true));
    }
    if let Some(pron) = inflected(bare) {
        return Some((pron, true));
    }
    let letters: String = bare.chars().filter(char::is_ascii_alphabetic).collect();
    letter_to_sound(&letters).map(|p| (p, false))
}

fn append(mut pron: Pron, symbols: &[&str]) -> Pron {
    for s in symbols {
        let ph = Ph::sym(s);
        if ph.is_vowel() {
            pron.stress.push(Stress::None);
        }
        pron.phones.push(ph);
    }
    pron
}

fn last_symbol(pron: &Pron) -> &'static str {
    pron.phones.last().map_or("", |p| p.symbol())
}

fn voiceless(symbol: &str) -> bool {
    matches!(symbol, "p" | "t" | "k" | "f" | "θ")
}

fn sibilant(symbol: &str) -> bool {
    matches!(symbol, "s" | "z" | "ʃ" | "ʒ" | "tʃ" | "dʒ")
}

/// Candidate stems for a suffix-stripped word: as is, with silent e
/// restored, with a doubled consonant undone, and y restored from i.
fn stems(stem: &str) -> Vec<String> {
    let mut out = vec![stem.to_owned(), format!("{stem}e")];
    let b = stem.as_bytes();
    if b.len() >= 3 && b[b.len() - 1] == b[b.len() - 2] {
        out.push(stem[..stem.len() - 1].to_owned());
    }
    if let Some(s) = stem.strip_suffix('i') {
        out.push(format!("{s}y"));
    }
    out
}

/// A CMUdict stem plus a regular ending (plural, past, -ing, -er, -ly …).
fn inflected(word: &str) -> Option<Pron> {
    if let Some(stem) = word.strip_suffix("in").filter(|s| s.len() >= 2) {
        // g-dropping: rollin → rolling with ɪn.
        if let Some(mut pron) = cmu_lookup(&format!("{stem}ing"))
            && last_symbol(&pron) == "ŋ"
        {
            pron.phones.pop();
            pron.phones.push(Ph::sym("n"));
            return Some(pron);
        }
    }
    let rules: &[(&str, Tail)] = &[
        ("'s", |p| possessive(p)),
        ("s", |p| possessive(p)),
        ("es", |p| possessive(p)),
        ("ed", |p| match last_symbol(p) {
            "t" | "d" => vec!["ɪ", "d"],
            s if voiceless(s) || matches!(s, "s" | "ʃ" | "tʃ") => vec!["t"],
            _ => vec!["d"],
        }),
        ("ing", |_| vec!["ɪ", "ŋ"]),
        ("er", |_| vec!["ɚ"]),
        ("ers", |_| vec!["ɚ", "z"]),
        ("est", |_| vec!["ɪ", "s", "t"]),
        ("ly", |_| vec!["l", "i"]),
        ("ness", |_| vec!["n", "ə", "s"]),
        ("less", |_| vec!["l", "ə", "s"]),
        ("ful", |_| vec!["f", "ə", "l"]),
        ("ment", |_| vec!["m", "ə", "n", "t"]),
        ("y", |_| vec!["i"]),
        ("in'", |_| vec!["ɪ", "n"]),
    ];
    for (suffix, tail) in rules {
        let Some(stem) = word.strip_suffix(suffix) else {
            continue;
        };
        if stem.len() < 2 {
            continue;
        }
        for candidate in stems(stem) {
            if let Some(pron) = cmu_lookup(&candidate) {
                let symbols = tail(&pron);
                return Some(append(pron, &symbols));
            }
        }
    }
    None
}

fn possessive(pron: &Pron) -> Vec<&'static str> {
    let last = last_symbol(pron);
    if sibilant(last) {
        vec!["ɪ", "z"]
    } else if voiceless(last) {
        vec!["s"]
    } else {
        vec!["z"]
    }
}

fn is_vowel_letter(c: u8) -> bool {
    matches!(c, b'a' | b'e' | b'i' | b'o' | b'u' | b'y')
}

/// One grapheme of the rule-based reading.
#[derive(Debug, Clone)]
struct Unit {
    vowel: bool,
    text: String,
    /// Phoneme symbols (vowel units: the long/default reading, adjusted later).
    phones: Vec<&'static str>,
}

/// Unstressed prefixes that move stress to the second syllable.
const STRESS_SHIFT_PREFIXES: &[&str] = &[
    "be", "de", "re", "un", "dis", "mis", "con", "com", "ex", "em", "en", "im", "in", "pre", "a",
];

/// Letter-to-sound rules for an unknown lowercase ASCII word.
pub fn letter_to_sound(word: &str) -> Option<Pron> {
    if !word.bytes().all(|b| b.is_ascii_lowercase()) {
        return None;
    }
    if let Some((stem, tail)) = split_ending(word) {
        let pron = lts_core(&stem)?;
        let symbols = tail(&pron);
        return Some(append(pron, &symbols));
    }
    lts_core(word)
}

type Tail = fn(&Pron) -> Vec<&'static str>;

/// Regular endings the rules handle on the stem (silent e of -es/-ed).
fn split_ending(word: &str) -> Option<(String, Tail)> {
    let b = word.as_bytes();
    let n = b.len();
    let cons = |c: u8| !is_vowel_letter(c);
    // Consonant-vowel-consonant before the ending: the stem had a silent e.
    let restore_e = |stem: &str| -> String {
        let s = stem.as_bytes();
        let k = s.len();
        if k >= 3
            && cons(s[k - 1])
            && is_vowel_letter(s[k - 2])
            && cons(s[k - 3])
            && s[k - 1] != b'w'
            && s[k - 1] != b'x'
        {
            format!("{stem}e")
        } else {
            stem.to_owned()
        }
    };
    // Derivational suffixes after a silent e (finely, movement, careless).
    for suffix in ["ly", "ment", "ments", "ness", "less", "ful"] {
        if let Some(stem) = word.strip_suffix(suffix)
            && stem.len() >= 3
            && stem.ends_with('e')
            && cons(stem.as_bytes()[stem.len() - 2])
        {
            let tail: Tail = match suffix {
                "ly" => |_| vec!["l", "i"],
                "ment" => |_| vec!["m", "ə", "n", "t"],
                "ments" => |_| vec!["m", "ə", "n", "t", "s"],
                "ness" => |_| vec!["n", "ə", "s"],
                "less" => |_| vec!["l", "ə", "s"],
                _ => |_| vec!["f", "ə", "l"],
            };
            return Some((stem.to_owned(), tail));
        }
    }
    // Consonant + l before -ed/-ing is a syllabic le (crumbled, battling).
    let syllabic_le = |stem: &str| -> Option<String> {
        let s = stem.as_bytes();
        let k = s.len();
        (k >= 3 && s[k - 1] == b'l' && cons(s[k - 2]) && s[k - 2] != b'l')
            .then(|| format!("{stem}e"))
    };
    if n >= 5 && word.ends_with("ed") && cons(b[n - 3]) && !matches!(b[n - 3], b't' | b'd') {
        let raw = &word[..n - 2];
        let stem = syllabic_le(raw).unwrap_or_else(|| restore_e(raw));
        let tail: Tail = |p| {
            if voiceless(last_symbol(p)) || matches!(last_symbol(p), "s" | "ʃ" | "tʃ") {
                vec!["t"]
            } else {
                vec!["d"]
            }
        };
        return Some((stem, tail));
    }
    if n >= 5
        && word.ends_with("es")
        && cons(b[n - 3])
        && !matches!(b[n - 3], b's' | b'x' | b'z' | b'c' | b'g' | b'h')
        && !(b[n - 3] == b'l' && cons(b[n - 4]))
    {
        return Some((restore_e(&word[..n - 2]), possessive));
    }
    if n >= 4
        && word.ends_with('s')
        && !matches!(b[n - 2], b's' | b'u' | b'i')
        && !word.ends_with("es")
    {
        return Some((word[..n - 1].to_owned(), possessive));
    }
    if n >= 6 && word.ends_with("ing") && cons(b[n - 4]) {
        let stem = &word[..n - 3];
        let sb = stem.as_bytes();
        let k = sb.len();
        let stem = if let Some(le) = syllabic_le(stem) {
            le
        } else if k >= 3 && sb[k - 1] == sb[k - 2] {
            stem[..k - 1].to_owned()
        } else {
            restore_e(stem)
        };
        return Some((stem, |_| vec!["ɪ", "ŋ"]));
    }
    None
}

fn lts_core(word: &str) -> Option<Pron> {
    let w = word.as_bytes();
    let n = w.len();
    if n == 0 || !w.iter().all(u8::is_ascii_lowercase) {
        return None;
    }
    let s = |i: usize, pat: &str| word.get(i..).is_some_and(|r| r.starts_with(pat));
    let at_end = |i: usize| i >= n;
    let mut units: Vec<Unit> = Vec::new();
    let mut i = 0usize;
    // Silent final e: after a consonant, unless it is the only vowel or a
    // consonant + le ending (table).
    let silent_e = n >= 3
        && w[n - 1] == b'e'
        && !is_vowel_letter(w[n - 2])
        && !(w[n - 2] == b'l' && !is_vowel_letter(w[n - 3]))
        && w[..n - 1].iter().any(|&c| is_vowel_letter(c));
    let limit = if silent_e { n - 1 } else { n };
    while i < limit {
        let c = w[i];
        let next = w.get(i + 1).copied();
        let vowel_here =
            is_vowel_letter(c) && !(c == b'y' && (i == 0 || next.is_some_and(is_vowel_letter)));
        if vowel_here {
            let (len, phones): (usize, Vec<&'static str>) = if s(i, "igh") {
                (3, vec!["aɪ"])
            } else if s(i, "ough") {
                (4, vec!["ɔ"])
            } else if s(i, "eau") {
                (3, vec!["oʊ"])
            } else if s(i, "ee") || s(i, "ea") {
                if s(i, "ea") && i + 2 == limit && !silent_e && n > 3 {
                    (1, vec!["i"]) // idea, area: hiatus
                } else {
                    (2, vec!["i"])
                }
            } else if s(i, "ai") || s(i, "ay") || s(i, "ei") || s(i, "ey") {
                (2, vec!["eɪ"])
            } else if s(i, "oa") {
                (2, vec!["oʊ"])
            } else if s(i, "oo") {
                (2, vec!["u"])
            } else if s(i, "ou") {
                (2, vec!["aʊ"])
            } else if s(i, "ow") {
                (
                    2,
                    if at_end(i + 2) {
                        vec!["oʊ"]
                    } else {
                        vec!["aʊ"]
                    },
                )
            } else if s(i, "oi") || s(i, "oy") {
                (2, vec!["ɔɪ"])
            } else if s(i, "au") || s(i, "aw") {
                (2, vec!["ɔ"])
            } else if s(i, "ew") || s(i, "ue") || s(i, "ui") || s(i, "eu") {
                (2, vec!["u"])
            } else if s(i, "ie") {
                if i + 2 == n && n <= 4 {
                    (2, vec!["aɪ"])
                } else if i + 2 < n && w.get(i + 2).copied().is_some_and(is_vowel_letter) {
                    (1, vec!["i"])
                } else {
                    (2, vec!["i"])
                }
            } else if (s(i, "ia")
                || s(i, "io")
                || s(i, "iu")
                || s(i, "ua")
                || s(i, "uo")
                || s(i, "eo"))
                && !(i > 0 && matches!(w[i - 1], b't' | b's' | b'c' | b'x' | b'g') && c == b'i')
                && !(c == b'u' && i > 0 && matches!(w[i - 1], b'q' | b'g'))
            {
                (1, vec![single_long(c)])
            } else if c == b'u' && i > 0 && matches!(w[i - 1], b'q') {
                // qu handled as consonant cluster below
                (1, vec![single_long(c)])
            } else if i > 0
                && c == b'i'
                && matches!(w[i - 1], b't' | b's' | b'c' | b'x')
                && next.is_some_and(|x| matches!(x, b'a' | b'o' | b'u'))
            {
                // -tion, -cial, -sion: the i only palatalizes.
                let rest = &word[i + 1..];
                let len = if rest.starts_with("ou") { 3 } else { 2 };
                (len, vec!["ə"])
            } else {
                (1, vec![single_long(c)])
            };
            units.push(Unit {
                vowel: true,
                text: word[i..i + len].to_owned(),
                phones,
            });
            i += len;
            continue;
        }
        // Consonants.
        let prev_vowel = i > 0 && is_vowel_letter(w[i - 1]);
        let next_front = next.is_some_and(|x| matches!(x, b'e' | b'i' | b'y'));
        let (len, phones): (usize, Vec<&'static str>) = if s(i, "tch") {
            (3, vec!["tʃ"])
        } else if s(i, "sch") {
            (3, vec!["s", "k"])
        } else if s(i, "ch") {
            (2, vec!["tʃ"])
        } else if s(i, "sh") {
            (2, vec!["ʃ"])
        } else if s(i, "th") {
            (2, vec!["θ"])
        } else if s(i, "ph") {
            (2, vec!["f"])
        } else if s(i, "gh") {
            (2, if i == 0 { vec!["ɡ"] } else { vec![] })
        } else if s(i, "ck") {
            (2, vec!["k"])
        } else if s(i, "ng") {
            (2, vec!["ŋ"])
        } else if s(i, "nk") {
            (2, vec!["ŋ", "k"])
        } else if s(i, "qu") {
            (2, vec!["k", "w"])
        } else if s(i, "wh") {
            (2, vec!["w"])
        } else if i == 0 && s(i, "wr") {
            (2, vec!["r"])
        } else if i == 0 && (s(i, "kn") || s(i, "gn")) {
            (2, vec!["n"])
        } else if s(i, "mb") && at_end(i + 2) {
            (2, vec!["m"])
        } else if s(i, "tu") && w.get(i + 2) == Some(&b'r') && i > 0 {
            (1, vec!["tʃ"])
        } else if next == Some(c) && c != b'e' {
            (2, consonant(c, w.get(i + 2).copied(), prev_vowel))
        } else if c == b'c' {
            (1, if next_front { vec!["s"] } else { vec!["k"] })
        } else if c == b'g' {
            (
                1,
                if next_front && !s(i, "get") && !s(i, "give") {
                    vec!["dʒ"]
                } else {
                    vec!["ɡ"]
                },
            )
        } else {
            (1, consonant(c, next, prev_vowel))
        };
        units.push(Unit {
            vowel: false,
            text: word[i..i + len].to_owned(),
            phones,
        });
        i += len;
    }
    // A silent e lengthens the previous vowel over a single consonant.
    let nuclei: Vec<usize> = units
        .iter()
        .enumerate()
        .filter(|(_, u)| u.vowel)
        .map(|(k, _)| k)
        .collect();
    if nuclei.is_empty() {
        // "hmm", "brr", "skrrt": one syllable around a schwa.
        let mut pron = Pron::default();
        let mut placed = false;
        for (k, u) in units.iter().enumerate() {
            if !placed && k + 1 == units.len().div_ceil(2) {
                pron.phones.push(Ph::sym("ə"));
                pron.stress.push(Stress::Primary);
                placed = true;
            }
            pron.phones.extend(u.phones.iter().map(|s| Ph::sym(s)));
        }
        if !placed {
            pron.phones.push(Ph::sym("ə"));
            pron.stress.push(Stress::Primary);
        }
        return Some(pron);
    }
    let stressed = stress_position(word, nuclei.len());
    let mut pron = Pron::default();
    for (k, unit) in units.iter().enumerate() {
        if !unit.vowel {
            pron.phones.extend(unit.phones.iter().map(|s| Ph::sym(s)));
            continue;
        }
        let index = nuclei.iter().position(|&x| x == k).unwrap_or(0);
        let is_stressed = index == stressed;
        let last_nucleus = index + 1 == nuclei.len();
        let closed = {
            let following: Vec<&Unit> = units[k + 1..].iter().take_while(|u| !u.vowel).collect();
            let consonant_letters: usize = following.iter().map(|u| u.text.len()).sum();
            let followed_by_vowel = units.get(k + 1 + following.len()).is_some();
            if following.is_empty() || (last_nucleus && silent_e && consonant_letters == 1) {
                false
            } else if !followed_by_vowel {
                true
            } else {
                consonant_letters >= 2
            }
        };
        let next_r = units
            .get(k + 1)
            .is_some_and(|u| u.text == "r" || u.text == "rr");
        let r_final = next_r && !units.get(k + 2).is_some_and(|u| u.vowel);
        let symbol: &'static str = if unit.text.len() > 1 || unit.phones.first() == Some(&"ə") {
            unit.phones.first().copied().unwrap_or("ə")
        } else {
            let c = unit.text.as_bytes()[0];
            let word_final = k + 1 == units.len();
            if r_final {
                match (c, is_stressed) {
                    (b'a', true) => "ɑ",
                    (b'o', true) => "ɔ",
                    (_, true) => "ɝ",
                    _ => "ɚ",
                }
            } else if word_final {
                match c {
                    b'y' | b'i' if nuclei.len() > 1 => "i",
                    b'y' => "aɪ",
                    b'e' => "i",
                    b'o' => "oʊ",
                    b'u' => "u",
                    b'a' if nuclei.len() > 1 => "ə",
                    _ => "ɑ",
                }
            } else if !is_stressed {
                match c {
                    b'i' | b'y' => "ɪ",
                    _ => "ə",
                }
            } else if closed {
                match c {
                    b'a' => "æ",
                    b'e' => "ɛ",
                    b'i' | b'y' => "ɪ",
                    b'o' => "ɑ",
                    _ => "ʌ",
                }
            } else {
                single_long(c)
            }
        };
        pron.phones.push(Ph::sym(symbol));
        pron.stress.push(if is_stressed {
            Stress::Primary
        } else {
            Stress::None
        });
    }
    // Drop the r right after ɝ/ɚ.
    let mut cleaned = Vec::with_capacity(pron.phones.len());
    for (k, p) in pron.phones.iter().enumerate() {
        if p.symbol() == "r" && k > 0 && matches!(pron.phones[k - 1].symbol(), "ɝ" | "ɚ") {
            continue;
        }
        cleaned.push(*p);
    }
    pron.phones = cleaned;
    pron.normalize_stress(stressed);
    Some(pron)
}

fn single_long(c: u8) -> &'static str {
    match c {
        b'a' => "eɪ",
        b'e' => "i",
        b'i' | b'y' => "aɪ",
        b'o' => "oʊ",
        _ => "u",
    }
}

fn consonant(c: u8, next: Option<u8>, prev_vowel: bool) -> Vec<&'static str> {
    let symbol = match c {
        b'b' => "b",
        b'd' => "d",
        b'f' => "f",
        b'h' => {
            if prev_vowel && !next.is_some_and(is_vowel_letter) {
                return vec![];
            }
            "h"
        }
        b'j' => "dʒ",
        b'k' => "k",
        b'l' => "l",
        b'm' => "m",
        b'n' => "n",
        b'p' => "p",
        b'r' => "r",
        b's' => {
            if prev_vowel && next.is_some_and(is_vowel_letter) {
                "z"
            } else {
                "s"
            }
        }
        b't' => "t",
        b'v' => "v",
        b'w' => "w",
        b'x' => return vec!["k", "s"],
        b'y' => "j",
        b'z' => "z",
        b'c' => "k",
        b'g' => "ɡ",
        _ => return vec![],
    };
    vec![symbol]
}

fn stress_position(word: &str, nuclei: usize) -> usize {
    if nuclei < 2 {
        return 0;
    }
    if ["tion", "sion", "cian", "ic", "ical", "ity", "ious", "eous"]
        .iter()
        .any(|s| word.ends_with(s))
        && nuclei >= 3
    {
        return nuclei - 2;
    }
    if STRESS_SHIFT_PREFIXES
        .iter()
        .any(|p| word.starts_with(p) && word.len() > p.len() + 3)
    {
        return 1;
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonetics::syllabify::syllabify;
    use crate::project::SongLanguage;

    fn ipa(word: &str) -> String {
        let (pron, _) = pronounce(word).unwrap();
        pron.to_ipa(&syllabify(SongLanguage::En, &pron))
    }

    #[test]
    fn lexicon_and_inflections() {
        assert_eq!(ipa("rhyme"), "raɪm");
        assert_eq!(ipa("'cause"), "kəz");
        assert_eq!(ipa("rollin'"), "ˈroʊ.lɪn");
        assert!(pronounce("flexin").unwrap().1, "g-dropped lexicon stem");
    }

    #[test]
    fn rules_for_unknown_words() {
        let count = |w: &str| letter_to_sound(w).unwrap().syllable_count();
        assert_eq!(count("skrrt"), 1);
        assert_eq!(count("drip"), 1);
        assert_eq!(count("make"), 1);
        assert_eq!(count("table"), 2);
        assert_eq!(count("radio"), 3);
        assert_eq!(count("nation"), 2);
        assert_eq!(count("bling"), 1);
    }
}
