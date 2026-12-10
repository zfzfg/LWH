//! The shared IPA-based phoneme inventory (plan S10): one table for German and
//! English, vowel classes for impure rhymes and consonant classes for slant
//! rhymes, parsing of IPA strings and the ARPAbet → IPA mapping of CMUdict.

use serde::{Deserialize, Serialize};

/// Quality class of a vowel: long/short and tense/lax variants of the same
/// vowel share a class, so „Stadt“/„Staat“ or „bit“/„beat“ count as impure rhymes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum VowelClass {
    /// i, iː, ɪ
    I,
    /// y, yː, ʏ (ü)
    Y,
    /// e, eː, ɛ, ɛː, æ
    E,
    /// ø, øː, œ (ö)
    Oe,
    /// a, aː, ɑ, ɑː, ʌ
    A,
    /// o, oː, ɔ, ɔː, ɒ
    O,
    /// u, uː, ʊ
    U,
    /// ə (unstressed e)
    Schwa,
    /// ɐ, ɜ, ɝ, ɚ (r-coloured / vocalized r)
    Er,
    /// aɪ
    Ai,
    /// aʊ
    Au,
    /// ɔʏ, ɔɪ
    Oy,
    /// eɪ
    Ei,
    /// oʊ
    Ou,
}

impl VowelClass {
    /// Short stable label (used in rhyme keys and the API).
    pub fn label(self) -> &'static str {
        match self {
            Self::I => "i",
            Self::Y => "y",
            Self::E => "e",
            Self::Oe => "ø",
            Self::A => "a",
            Self::O => "o",
            Self::U => "u",
            Self::Schwa => "ə",
            Self::Er => "ɐ",
            Self::Ai => "aɪ",
            Self::Au => "aʊ",
            Self::Oy => "ɔʏ",
            Self::Ei => "eɪ",
            Self::Ou => "oʊ",
        }
    }
}

/// Articulation class of a consonant (voicing is ignored) for slant rhymes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ConsonantClass {
    /// p, b
    Labial,
    /// t, d
    Alveolar,
    /// k, g, ʔ
    Velar,
    /// m, n, ŋ
    Nasal,
    /// f, v, pf
    LabioFricative,
    /// s, z, ʃ, ʒ, ts, tʃ, dʒ
    Sibilant,
    /// ç, x, h
    Dorsal,
    /// θ, ð
    Dental,
    /// l, r, ʁ, ɐ̯
    Liquid,
    /// j, w
    Glide,
}

#[derive(Debug, Clone, Copy)]
enum Kind {
    Vowel(VowelClass),
    Consonant(ConsonantClass),
}

use ConsonantClass as C;
use VowelClass as V;

/// The inventory. Order matters only for [`Ph`] indices; parsing is longest-match.
const PHONES: &[(&str, Kind)] = &[
    ("iː", Kind::Vowel(V::I)),
    ("i", Kind::Vowel(V::I)),
    ("ɪ", Kind::Vowel(V::I)),
    ("yː", Kind::Vowel(V::Y)),
    ("y", Kind::Vowel(V::Y)),
    ("ʏ", Kind::Vowel(V::Y)),
    ("eː", Kind::Vowel(V::E)),
    ("e", Kind::Vowel(V::E)),
    ("ɛː", Kind::Vowel(V::E)),
    ("ɛ", Kind::Vowel(V::E)),
    ("æ", Kind::Vowel(V::E)),
    ("øː", Kind::Vowel(V::Oe)),
    ("ø", Kind::Vowel(V::Oe)),
    ("œ", Kind::Vowel(V::Oe)),
    ("aː", Kind::Vowel(V::A)),
    ("a", Kind::Vowel(V::A)),
    ("ɑː", Kind::Vowel(V::A)),
    ("ɑ", Kind::Vowel(V::A)),
    ("ʌ", Kind::Vowel(V::A)),
    ("ɒ", Kind::Vowel(V::O)),
    ("ɔː", Kind::Vowel(V::O)),
    ("ɔ", Kind::Vowel(V::O)),
    ("oː", Kind::Vowel(V::O)),
    ("o", Kind::Vowel(V::O)),
    ("uː", Kind::Vowel(V::U)),
    ("u", Kind::Vowel(V::U)),
    ("ʊ", Kind::Vowel(V::U)),
    ("ə", Kind::Vowel(V::Schwa)),
    ("ɐ", Kind::Vowel(V::Er)),
    ("ɜː", Kind::Vowel(V::Er)),
    ("ɜ", Kind::Vowel(V::Er)),
    ("ɝ", Kind::Vowel(V::Er)),
    ("ɚ", Kind::Vowel(V::Er)),
    ("aɪ", Kind::Vowel(V::Ai)),
    ("aʊ", Kind::Vowel(V::Au)),
    ("ɔʏ", Kind::Vowel(V::Oy)),
    ("ɔɪ", Kind::Vowel(V::Oy)),
    ("eɪ", Kind::Vowel(V::Ei)),
    ("oʊ", Kind::Vowel(V::Ou)),
    ("p", Kind::Consonant(C::Labial)),
    ("b", Kind::Consonant(C::Labial)),
    ("t", Kind::Consonant(C::Alveolar)),
    ("d", Kind::Consonant(C::Alveolar)),
    ("k", Kind::Consonant(C::Velar)),
    ("ɡ", Kind::Consonant(C::Velar)),
    ("ʔ", Kind::Consonant(C::Velar)),
    ("m", Kind::Consonant(C::Nasal)),
    ("n", Kind::Consonant(C::Nasal)),
    ("ŋ", Kind::Consonant(C::Nasal)),
    ("f", Kind::Consonant(C::LabioFricative)),
    ("v", Kind::Consonant(C::LabioFricative)),
    ("pf", Kind::Consonant(C::LabioFricative)),
    ("s", Kind::Consonant(C::Sibilant)),
    ("z", Kind::Consonant(C::Sibilant)),
    ("ʃ", Kind::Consonant(C::Sibilant)),
    ("ʒ", Kind::Consonant(C::Sibilant)),
    ("ts", Kind::Consonant(C::Sibilant)),
    ("tʃ", Kind::Consonant(C::Sibilant)),
    ("dʒ", Kind::Consonant(C::Sibilant)),
    ("ç", Kind::Consonant(C::Dorsal)),
    ("x", Kind::Consonant(C::Dorsal)),
    ("h", Kind::Consonant(C::Dorsal)),
    ("θ", Kind::Consonant(C::Dental)),
    ("ð", Kind::Consonant(C::Dental)),
    ("l", Kind::Consonant(C::Liquid)),
    ("r", Kind::Consonant(C::Liquid)),
    ("ʁ", Kind::Consonant(C::Liquid)),
    ("ɐ̯", Kind::Consonant(C::Liquid)),
    ("j", Kind::Consonant(C::Glide)),
    ("w", Kind::Consonant(C::Glide)),
];

/// One phoneme of the inventory (index into the table; cheap to copy and compare).
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Ph(u8);

impl std::fmt::Debug for Ph {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.symbol())
    }
}

impl Ph {
    /// The phoneme for an exact inventory symbol (`None` if unknown).
    pub fn from_symbol(symbol: &str) -> Option<Self> {
        PHONES
            .iter()
            .position(|(s, _)| *s == symbol)
            .and_then(|i| u8::try_from(i).ok())
            .map(Ph)
    }

    /// The phoneme for a symbol that is known to be in the inventory.
    ///
    /// Only used with literals from this crate's rule tables; an unknown
    /// symbol is a programming error and falls back to schwa.
    pub(crate) fn sym(symbol: &str) -> Self {
        debug_assert!(
            Self::from_symbol(symbol).is_some(),
            "unknown phoneme {symbol}"
        );
        Self::from_symbol(symbol).unwrap_or(Ph(27))
    }

    /// IPA symbol.
    pub fn symbol(self) -> &'static str {
        PHONES.get(self.0 as usize).map_or("ə", |(s, _)| s)
    }

    fn kind(self) -> Kind {
        PHONES
            .get(self.0 as usize)
            .map_or(Kind::Vowel(V::Schwa), |(_, k)| *k)
    }

    /// Whether the phoneme is a syllable nucleus (vowel or diphthong).
    pub fn is_vowel(self) -> bool {
        matches!(self.kind(), Kind::Vowel(_))
    }

    /// Vowel class (`None` for consonants).
    pub fn vowel_class(self) -> Option<VowelClass> {
        match self.kind() {
            Kind::Vowel(v) => Some(v),
            Kind::Consonant(_) => None,
        }
    }

    /// Consonant class (`None` for vowels).
    pub fn consonant_class(self) -> Option<ConsonantClass> {
        match self.kind() {
            Kind::Consonant(c) => Some(c),
            Kind::Vowel(_) => None,
        }
    }
}

/// Stress of a syllable.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum Stress {
    /// Unstressed.
    #[default]
    None,
    /// Primary stress.
    Primary,
    /// Secondary stress.
    Secondary,
}

/// A pronunciation: phonemes plus one stress value per nucleus, and optional
/// explicit syllable boundaries (phone indices where a new syllable starts).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Pron {
    /// Phonemes in order.
    pub phones: Vec<Ph>,
    /// Stress per vowel nucleus, in order (`len` = number of nuclei).
    pub stress: Vec<Stress>,
    /// Explicit syllable starts (from an IPA string with dots); empty = derive.
    pub breaks: Vec<usize>,
}

impl Pron {
    /// Number of syllables (= vowel nuclei).
    pub fn syllable_count(&self) -> usize {
        self.phones.iter().filter(|p| p.is_vowel()).count()
    }

    /// Ensures `stress` has one entry per nucleus; without any primary stress
    /// the nucleus at `default_primary` (clamped) gets it.
    pub fn normalize_stress(&mut self, default_primary: usize) {
        let n = self.syllable_count();
        self.stress.resize(n, Stress::None);
        if n > 0 && !self.stress.contains(&Stress::Primary) {
            self.stress[default_primary.min(n - 1)] = Stress::Primary;
        }
    }

    /// IPA transcription with syllable dots and stress marks („ˈreː.ɡən“).
    pub fn to_ipa(&self, syllables: &[(usize, usize)]) -> String {
        let mut out = String::new();
        let mut nucleus = 0usize;
        for (i, &(start, end)) in syllables.iter().enumerate() {
            if i > 0 {
                out.push('.');
            }
            let slice = &self.phones[start..end];
            let has_vowel = slice.iter().any(|p| p.is_vowel());
            if has_vowel {
                match self.stress.get(nucleus) {
                    Some(Stress::Primary) if syllables.len() > 1 => out.push('ˈ'),
                    Some(Stress::Secondary) => out.push('ˌ'),
                    _ => {}
                }
                nucleus += 1;
            }
            for p in slice {
                out.push_str(p.symbol());
            }
        }
        out
    }
}

/// Parses an IPA string („ˈreː.ɡən“) into a [`Pron`].
///
/// Accepts the inventory symbols plus a few ASCII conveniences for user
/// entries: `'` = primary stress, `,` = secondary stress, `:` = length mark,
/// `g` = ɡ, `R` = ʁ. Spaces and hyphens are ignored, `.` marks a syllable
/// boundary. Returns `None` for unknown characters or a string without vowel.
pub fn parse_ipa(input: &str) -> Option<Pron> {
    let normalized: String = input
        .trim()
        .chars()
        .map(|c| match c {
            '\'' | '\u{2019}' => 'ˈ',
            ',' => 'ˌ',
            ':' => 'ː',
            'g' => 'ɡ',
            'R' => 'ʁ',
            c => c,
        })
        .collect();
    let mut sorted: Vec<(usize, &str)> = PHONES.iter().map(|(s, _)| *s).enumerate().collect();
    sorted.sort_by_key(|(_, s)| std::cmp::Reverse(s.len()));
    let mut pron = Pron::default();
    let mut pending_stress = Stress::None;
    let mut pending_break = false;
    let mut rest = normalized.as_str();
    while let Some(c) = rest.chars().next() {
        match c {
            'ˈ' | 'ˌ' => {
                pending_stress = if c == 'ˈ' {
                    Stress::Primary
                } else {
                    Stress::Secondary
                };
                pending_break = !pron.phones.is_empty();
                rest = &rest[c.len_utf8()..];
                continue;
            }
            '.' => {
                pending_break = !pron.phones.is_empty();
                rest = &rest[1..];
                continue;
            }
            ' ' | '-' | '\u{361}' => {
                rest = &rest[c.len_utf8()..];
                continue;
            }
            _ => {}
        }
        let (index, symbol) = sorted.iter().find(|(_, s)| rest.starts_with(*s))?;
        let ph = Ph(u8::try_from(*index).ok()?);
        if pending_break {
            pron.breaks.push(pron.phones.len());
            pending_break = false;
        }
        if ph.is_vowel() {
            pron.stress.push(pending_stress);
            pending_stress = Stress::None;
        }
        pron.phones.push(ph);
        rest = &rest[symbol.len()..];
    }
    if pron.stress.is_empty() {
        return None;
    }
    pron.normalize_stress(0);
    Some(pron)
}

/// Converts one ARPAbet symbol (with optional stress digit) to an inventory
/// phoneme and, for vowels, its stress.
pub(crate) fn arpabet(symbol: &str) -> Option<(Ph, Option<Stress>)> {
    let (base, digit) = match symbol.as_bytes().last() {
        Some(b @ b'0'..=b'2') => (&symbol[..symbol.len() - 1], Some(*b)),
        _ => (symbol, None),
    };
    let stress = digit.map(|d| match d {
        b'1' => Stress::Primary,
        b'2' => Stress::Secondary,
        _ => Stress::None,
    });
    // Unstressed AH is schwa, unstressed ER is ɚ, stressed ER is ɝ.
    let first = match base {
        "AA" => "ɑ",
        "AE" => "æ",
        "AH" => {
            if digit == Some(b'0') {
                "ə"
            } else {
                "ʌ"
            }
        }
        "AO" => "ɔ",
        "AW" => "aʊ",
        "AY" => "aɪ",
        "EH" => "ɛ",
        "ER" => {
            if digit == Some(b'0') {
                "ɚ"
            } else {
                "ɝ"
            }
        }
        "EY" => "eɪ",
        "IH" => "ɪ",
        "IY" => "i",
        "OW" => "oʊ",
        "OY" => "ɔɪ",
        "UH" => "ʊ",
        "UW" => "u",
        "B" => "b",
        "CH" => "tʃ",
        "D" => "d",
        "DH" => "ð",
        "F" => "f",
        "G" => "ɡ",
        "HH" => "h",
        "JH" => "dʒ",
        "K" => "k",
        "L" => "l",
        "M" => "m",
        "N" => "n",
        "NG" => "ŋ",
        "P" => "p",
        "R" => "r",
        "S" => "s",
        "SH" => "ʃ",
        "T" => "t",
        "TH" => "θ",
        "V" => "v",
        "W" => "w",
        "Y" => "j",
        "Z" => "z",
        "ZH" => "ʒ",
        _ => return None,
    };
    Some((Ph::sym(first), stress))
}

/// Parses a CMUdict pronunciation („R EH1 D“) into a [`Pron`].
pub(crate) fn parse_arpabet(phones: &str) -> Option<Pron> {
    let mut pron = Pron::default();
    for symbol in phones.split_whitespace() {
        let (first, stress) = arpabet(symbol)?;
        pron.phones.push(first);
        if first.is_vowel() {
            pron.stress.push(stress.unwrap_or(Stress::None));
        }
    }
    if pron.stress.is_empty() {
        return None;
    }
    pron.normalize_stress(0);
    Some(pron)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_symbol_round_trips_and_classes_are_consistent() {
        for (i, (symbol, _)) in PHONES.iter().enumerate() {
            let ph = Ph::from_symbol(symbol).unwrap();
            assert_eq!(ph.0 as usize, i, "duplicate symbol {symbol}");
            assert_eq!(ph.symbol(), *symbol);
            assert_ne!(ph.vowel_class().is_some(), ph.consonant_class().is_some());
        }
        assert_eq!(Ph(27).symbol(), "ə");
    }

    #[test]
    fn parses_ipa_with_stress_dots_and_ascii_conveniences() {
        let pron = parse_ipa("ˈreː.ɡən").unwrap();
        let symbols: Vec<&str> = pron.phones.iter().map(|p| p.symbol()).collect();
        assert_eq!(symbols, ["r", "eː", "ɡ", "ə", "n"]);
        assert_eq!(pron.stress, [Stress::Primary, Stress::None]);
        assert_eq!(pron.breaks, [2]);
        let ascii = parse_ipa("be'Ro:n").unwrap();
        assert_eq!(ascii.stress, [Stress::None, Stress::Primary]);
        assert_eq!(ascii.phones[2].symbol(), "ʁ");
        assert_eq!(ascii.phones[3].symbol(), "oː");
        assert!(parse_ipa("xyz§").is_none());
        assert!(parse_ipa("pst").is_none(), "no vowel");
    }

    #[test]
    fn arpabet_maps_vowels_with_stress() {
        let pron = parse_arpabet("AH0 B AW1 T").unwrap();
        let symbols: Vec<&str> = pron.phones.iter().map(|p| p.symbol()).collect();
        assert_eq!(symbols, ["ə", "b", "aʊ", "t"]);
        assert_eq!(pron.stress, [Stress::None, Stress::Primary]);
        assert_eq!(pron.to_ipa(&[(0, 1), (1, 4)]), "ə.ˈbaʊt");
        assert!(parse_arpabet("QQ1").is_none());
    }
}
