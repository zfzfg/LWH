//! Phonemic syllabification by onset maximization with per-language legal
//! onsets (plan S10). Explicit boundaries from an IPA string win.

use super::inventory::{Ph, Pron};
use crate::project::SongLanguage;

const EN_ONSETS: &[&str] = &[
    "p l", "p r", "b l", "b r", "t r", "d r", "k l", "k r", "ɡ l", "ɡ r", "f l", "f r", "θ r",
    "ʃ r", "s p", "s t", "s k", "s m", "s n", "s l", "s w", "s f", "t w", "d w", "k w", "ɡ w",
    "θ w", "p j", "b j", "f j", "v j", "h j", "k j", "m j", "s p l", "s p r", "s t r", "s k r",
    "s k w", "s k j", "s p j",
];

const DE_ONSETS: &[&str] = &[
    "p l", "p r", "b l", "b r", "t r", "d r", "k l", "k r", "ɡ l", "ɡ r", "f l", "f r", "v r",
    "ʃ l", "ʃ m", "ʃ n", "ʃ p", "ʃ t", "ʃ v", "ʃ r", "k n", "ɡ n", "k v", "p s", "ts v", "pf l",
    "pf r", "ʃ p r", "ʃ t r", "ʃ p l", "t ʁ", "d ʁ", "p ʁ", "b ʁ", "k ʁ", "ɡ ʁ", "f ʁ", "v ʁ",
    "ʃ ʁ", "ʃ p ʁ", "ʃ t ʁ", "pf ʁ",
];

fn legal_onset(language: SongLanguage, cluster: &[Ph]) -> bool {
    match cluster {
        [] => true,
        [single] => !matches!(single.symbol(), "ŋ" | "ɐ̯" | "ʔ"),
        _ => {
            let key = cluster
                .iter()
                .map(|p| p.symbol())
                .collect::<Vec<_>>()
                .join(" ");
            let table = match language {
                SongLanguage::En => EN_ONSETS,
                SongLanguage::De => DE_ONSETS,
            };
            table.contains(&key.as_str())
        }
    }
}

/// Splits `pron` into syllables as half-open phone index ranges.
///
/// Consonants before the first and after the last nucleus belong to the first
/// and last syllable; a cluster between two nuclei gives the next syllable its
/// longest legal onset. Words without a vowel yield one range over everything.
pub fn syllabify(language: SongLanguage, pron: &Pron) -> Vec<(usize, usize)> {
    let phones = &pron.phones;
    let nuclei: Vec<usize> = phones
        .iter()
        .enumerate()
        .filter(|(_, p)| p.is_vowel())
        .map(|(i, _)| i)
        .collect();
    if nuclei.is_empty() {
        return vec![(0, phones.len())];
    }
    let mut starts = vec![0usize];
    for pair in nuclei.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        let explicit = pron.breaks.iter().copied().find(|&s| s > a && s <= b);
        let start = explicit.unwrap_or_else(|| {
            let cluster = &phones[a + 1..b];
            (0..=cluster.len())
                .find(|&k| legal_onset(language, &cluster[k..]))
                .map_or(b, |k| a + 1 + k)
        });
        starts.push(start);
    }
    starts
        .iter()
        .enumerate()
        .map(|(i, &s)| (s, starts.get(i + 1).copied().unwrap_or(phones.len())))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonetics::inventory::parse_ipa;

    fn split(language: SongLanguage, ipa: &str) -> String {
        let mut pron = parse_ipa(ipa).unwrap();
        pron.breaks.clear();
        let syllables = syllabify(language, &pron);
        pron.to_ipa(&syllables).replace('ˈ', "")
    }

    #[test]
    fn maximizes_legal_onsets() {
        assert_eq!(split(SongLanguage::De, "naxtlɪçt"), "naxt.lɪçt");
        assert_eq!(split(SongLanguage::De, "baːnʃtaɪk"), "baːn.ʃtaɪk");
        assert_eq!(split(SongLanguage::De, "fɛnstɐ"), "fɛns.tɐ");
        assert_eq!(split(SongLanguage::En, "ɪkstrim"), "ɪk.strim");
        assert_eq!(split(SongLanguage::En, "sɪŋɚ"), "sɪŋ.ɚ");
    }

    #[test]
    fn explicit_breaks_win() {
        let pron = parse_ipa("ˈfɛn.stɐ").unwrap();
        assert_eq!(syllabify(SongLanguage::De, &pron), [(0, 3), (3, 6)]);
    }
}
