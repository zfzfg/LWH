//! Numbers as spoken words (plan S10): cardinals up to 9999 and years, in
//! German and English, so „24/7“ or „1999“ count the syllables you rap.

use crate::project::SongLanguage;

const EN_ONES: [&str; 20] = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
];
const EN_TENS: [&str; 10] = [
    "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety",
];

fn en_below_100(n: u32, out: &mut Vec<String>) {
    if n < 20 {
        out.push(EN_ONES[n as usize].to_owned());
    } else {
        out.push(EN_TENS[(n / 10) as usize].to_owned());
        if !n.is_multiple_of(10) {
            out.push(EN_ONES[(n % 10) as usize].to_owned());
        }
    }
}

fn en_below_10000(n: u32, out: &mut Vec<String>) {
    if n >= 1000 {
        en_below_100(n / 1000, out);
        out.push("thousand".to_owned());
    }
    let rest = n % 1000;
    if rest >= 100 {
        en_below_100(rest / 100, out);
        out.push("hundred".to_owned());
    }
    let rest = rest % 100;
    if rest > 0 || n == 0 {
        en_below_100(rest, out);
    }
}

const DE_ONES: [&str; 20] = [
    "null",
    "eins",
    "zwei",
    "drei",
    "vier",
    "fünf",
    "sechs",
    "sieben",
    "acht",
    "neun",
    "zehn",
    "elf",
    "zwölf",
    "dreizehn",
    "vierzehn",
    "fünfzehn",
    "sechzehn",
    "siebzehn",
    "achtzehn",
    "neunzehn",
];
const DE_TENS: [&str; 10] = [
    "", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig",
];

fn de_unit(n: u32, standalone: bool) -> &'static str {
    match n {
        1 if !standalone => "ein",
        _ => DE_ONES[n as usize],
    }
}

fn de_below_100(n: u32, standalone: bool, out: &mut Vec<String>) {
    if n < 20 {
        out.push(de_unit(n, standalone).to_owned());
    } else {
        if !n.is_multiple_of(10) {
            out.push(de_unit(n % 10, false).to_owned());
            out.push("und".to_owned());
        }
        out.push(DE_TENS[(n / 10) as usize].to_owned());
    }
}

fn de_below_10000(n: u32, out: &mut Vec<String>) {
    if n >= 1000 {
        de_below_100(n / 1000, false, out);
        out.push("tausend".to_owned());
    }
    let rest = n % 1000;
    if rest >= 100 {
        de_below_100(rest / 100, false, out);
        out.push("hundert".to_owned());
    }
    let rest = rest % 100;
    if rest > 0 || n == 0 {
        de_below_100(rest, true, out);
    }
}

/// Spoken words of the digit string `digits` (ASCII digits only).
///
/// Cardinals up to 9999; four-digit years 1100–1999 the way they are spoken
/// („nineteen ninety-nine“, „neunzehnhundertneunundneunzig“), English years
/// 2010–2099 as „twenty twenty-four“. Longer numbers are read digit by digit.
/// The words are returned as separate parts (compounds split).
pub fn number_words(language: SongLanguage, digits: &str) -> Vec<String> {
    let mut out = Vec::new();
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return out;
    }
    let value: Option<u32> = if digits.len() <= 4 {
        digits.parse().ok()
    } else {
        None
    };
    let Some(n) = value else {
        for b in digits.bytes() {
            out.extend(number_words(language, &char::from(b).to_string()));
        }
        return out;
    };
    let is_year = digits.len() == 4 && (1100..=1999).contains(&n);
    match language {
        SongLanguage::En => {
            if is_year || (2010..=2099).contains(&n) {
                en_below_100(n / 100, &mut out);
                let rest = n % 100;
                if rest == 0 {
                    out.push("hundred".to_owned());
                } else if rest < 10 {
                    out.push("oh".to_owned());
                    en_below_100(rest, &mut out);
                } else {
                    en_below_100(rest, &mut out);
                }
            } else {
                en_below_10000(n, &mut out);
            }
        }
        SongLanguage::De => {
            if is_year {
                de_below_100(n / 100, false, &mut out);
                out.push("hundert".to_owned());
                if n % 100 > 0 {
                    de_below_100(n % 100, true, &mut out);
                }
            } else {
                de_below_10000(n, &mut out);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn said(language: SongLanguage, digits: &str) -> String {
        number_words(language, digits).join(" ")
    }

    #[test]
    fn english_cardinals_and_years() {
        assert_eq!(said(SongLanguage::En, "0"), "zero");
        assert_eq!(said(SongLanguage::En, "24"), "twenty four");
        assert_eq!(said(SongLanguage::En, "100"), "one hundred");
        assert_eq!(
            said(SongLanguage::En, "9999"),
            "nine thousand nine hundred ninety nine"
        );
        assert_eq!(said(SongLanguage::En, "1999"), "nineteen ninety nine");
        assert_eq!(said(SongLanguage::En, "1905"), "nineteen oh five");
        assert_eq!(said(SongLanguage::En, "1900"), "nineteen hundred");
        assert_eq!(said(SongLanguage::En, "2024"), "twenty twenty four");
        assert_eq!(said(SongLanguage::En, "2005"), "two thousand five");
        assert_eq!(said(SongLanguage::En, "12345"), "one two three four five");
    }

    #[test]
    fn german_cardinals_and_years() {
        assert_eq!(said(SongLanguage::De, "1"), "eins");
        assert_eq!(said(SongLanguage::De, "21"), "ein und zwanzig");
        assert_eq!(said(SongLanguage::De, "101"), "ein hundert eins");
        assert_eq!(
            said(SongLanguage::De, "2024"),
            "zwei tausend vier und zwanzig"
        );
        assert_eq!(
            said(SongLanguage::De, "1999"),
            "neunzehn hundert neun und neunzig"
        );
        assert_eq!(said(SongLanguage::De, "1100"), "elf hundert");
        assert!(number_words(SongLanguage::De, "4a").is_empty());
    }
}
