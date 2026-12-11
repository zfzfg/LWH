//! Rhyme keys and rhyme scoring (plan S10).
//!
//! 1. **Perfect:** identical phonemes from the last stressed vowel on
//!    („Regen“/„Segen“, „night“/„light“).
//! 2. **Slant (impure):** the trailing vowels agree by vowel class and the
//!    consonants mostly by articulation class, with the same final coda
//!    („Regen“/„Leben“, „time“/„line“).
//! 3. **Assonance:** only the vowel classes of the last syllables agree
//!    („Nacht“/„hart“) – multi-syllable assonance is what rap rhymes live on.

use serde::{Deserialize, Serialize};

use super::inventory::{ConsonantClass, Ph, Pron, Stress, VowelClass};

/// Kind of a rhyme between two words.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum RhymeKind {
    /// Same pronunciation (not a rhyme in the useful sense).
    Identical,
    /// Identical from the last stressed vowel on.
    Perfect,
    /// Same vowels and similar consonants (impure rhyme).
    Slant,
    /// Same vowels only.
    Assonance,
    /// No rhyme.
    None,
}

/// Result of [`rhyme_score`].
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RhymeScore {
    /// Strength 0…1.
    pub score: f32,
    /// Kind of rhyme.
    pub kind: RhymeKind,
    /// Number of trailing syllables whose vowels agree.
    pub syllables: u32,
}

impl RhymeScore {
    const NONE: Self = Self {
        score: 0.0,
        kind: RhymeKind::None,
        syllables: 0,
    };
}

fn nuclei(pron: &Pron) -> Vec<usize> {
    pron.phones
        .iter()
        .enumerate()
        .filter(|(_, p)| p.is_vowel())
        .map(|(i, _)| i)
        .collect()
}

/// Index (into the nuclei) of the last stressed nucleus (primary or
/// secondary), clamped into `nuclei` so a `Pron` whose stress entries do
/// not line up with its nuclei cannot point past the last vowel.
fn last_stressed(pron: &Pron, nuclei: usize) -> usize {
    pron.stress
        .iter()
        .rposition(|s| *s != Stress::None)
        .unwrap_or_else(|| nuclei.saturating_sub(1))
        .min(nuclei.saturating_sub(1))
}

/// Phonemes from the last stressed vowel to the end.
pub fn rhyme_tail(pron: &Pron) -> &[Ph] {
    let nuclei = nuclei(pron);
    match nuclei.get(last_stressed(pron, nuclei.len())) {
        Some(&start) => &pron.phones[start..],
        None => &pron.phones[..],
    }
}

/// The perfect-rhyme key: IPA of [`rhyme_tail`].
pub fn perfect_key(pron: &Pron) -> String {
    rhyme_tail(pron).iter().map(|p| p.symbol()).collect()
}

/// Vowel classes of all syllables in order (the vowel pattern for assonance).
pub fn vowel_pattern(pron: &Pron) -> Vec<VowelClass> {
    pron.phones.iter().filter_map(|p| p.vowel_class()).collect()
}

/// Consonant classes after each of the last `k` nuclei (the codas, including
/// the onset of the following syllable).
fn consonant_groups(pron: &Pron, k: usize) -> Vec<Vec<ConsonantClass>> {
    let nuclei = nuclei(pron);
    let first = nuclei.len().saturating_sub(k);
    nuclei[first..]
        .iter()
        .enumerate()
        .map(|(j, &start)| {
            let end = nuclei
                .get(first + j + 1)
                .copied()
                .unwrap_or(pron.phones.len());
            pron.phones[start + 1..end]
                .iter()
                .filter_map(|p| p.consonant_class())
                .collect()
        })
        .collect()
}

/// How well two pronunciations rhyme.
pub fn rhyme_score(a: &Pron, b: &Pron) -> RhymeScore {
    if a.phones.is_empty() || b.phones.is_empty() {
        return RhymeScore::NONE;
    }
    let va = vowel_pattern(a);
    let vb = vowel_pattern(b);
    let matched = va
        .iter()
        .rev()
        .zip(vb.iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    if a.phones == b.phones {
        return RhymeScore {
            score: 0.3,
            kind: RhymeKind::Identical,
            syllables: u32::try_from(va.len()).unwrap_or(0),
        };
    }
    if matched == 0 {
        return RhymeScore::NONE;
    }
    let syllables = u32::try_from(matched).unwrap_or(0);
    let multi = (matched.min(4) - 1) as f32;
    let tail_a = va.len() - last_stressed(a, va.len());
    let tail_b = vb.len() - last_stressed(b, vb.len());
    if rhyme_tail(a) == rhyme_tail(b) {
        return RhymeScore {
            score: (0.85 + 0.05 * multi).min(1.0),
            kind: RhymeKind::Perfect,
            syllables,
        };
    }
    // The agreeing vowels must cover the stressed tails of both words
    // („fire“/„her“ is no rhyme), or at least two syllables reaching the
    // stressed vowel of the shorter word (compounds: „Regenbogen“/„gelogen“).
    // Agreeing schwas alone never make a rhyme („Regen“/„haben“).
    let covers = matched >= tail_a.max(tail_b) || (matched >= 2 && matched >= tail_a.min(tail_b));
    let full_vowel = va
        .iter()
        .rev()
        .take(matched)
        .any(|v| !matches!(v, VowelClass::Schwa | VowelClass::Er));
    if !covers || !full_vowel {
        return RhymeScore::NONE;
    }
    let ga = consonant_groups(a, matched);
    let gb = consonant_groups(b, matched);
    let equal = ga.iter().zip(&gb).filter(|(x, y)| x == y).count();
    let ratio = equal as f32 / matched as f32;
    let final_equal = ga.last() == gb.last();
    if final_equal && ratio >= 0.5 {
        RhymeScore {
            score: (0.55 + 0.25 * ratio + 0.05 * multi).min(0.84),
            kind: RhymeKind::Slant,
            syllables,
        }
    } else {
        RhymeScore {
            score: (0.4 + 0.1 * multi).min(0.7),
            kind: RhymeKind::Assonance,
            syllables,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonetics::inventory::parse_ipa;

    fn score(a: &str, b: &str) -> RhymeScore {
        rhyme_score(&parse_ipa(a).unwrap(), &parse_ipa(b).unwrap())
    }

    #[test]
    fn kinds_and_strengths() {
        let perfect = score("ˈreː.ɡən", "ˈzeː.ɡən");
        assert_eq!((perfect.kind, perfect.syllables), (RhymeKind::Perfect, 2));
        let slant = score("ˈreː.ɡən", "ˈleː.bən");
        assert_eq!(slant.kind, RhymeKind::Slant);
        let assonance = score("naxt", "haːɐ̯t");
        assert_eq!(assonance.kind, RhymeKind::Assonance);
        assert!(perfect.score > slant.score && slant.score > assonance.score);
        assert_eq!(score("ˈreː.ɡən", "ˈhaː.bən").kind, RhymeKind::None);
        assert_eq!(score("naxt", "naxt").kind, RhymeKind::Identical);
        assert_eq!(
            perfect_key(&parse_ipa("ˈreː.ɡən.boː.ɡən").unwrap()),
            "eːɡənboːɡən"
        );
    }

    #[test]
    fn inconsistent_stress_len_does_not_panic() {
        // `Pron` fields are pub, so a stress vec longer than the nuclei
        // count must clamp instead of underflowing the tail length.
        let bad = Pron {
            phones: vec![Ph::from_symbol("æ").unwrap()],
            stress: vec![Stress::None, Stress::None, Stress::Primary],
            breaks: Vec::new(),
        };
        assert_eq!(rhyme_tail(&bad).len(), 1);
        assert_eq!(rhyme_score(&bad, &parse_ipa("vɛlt").unwrap()).syllables, 1);
    }

    #[test]
    fn multi_syllable_perfect_rhymes_score_higher() {
        let one = score("ˈlaɪt", "ˈnaɪt");
        let two = score("ˈfaɪ.tɚ", "ˈraɪ.tɚ");
        assert_eq!(two.syllables, 2);
        assert!(two.score > one.score);
    }
}
