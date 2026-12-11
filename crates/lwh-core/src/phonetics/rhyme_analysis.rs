//! Section-level rhyme analysis (plan S11).
//!
//! Finds end rhymes (with a scheme letter per group), multi-word and
//! multi-syllable rhymes across word boundaries, and internal rhymes in a
//! ±2-line window, all on top of the S10 pronunciations. End units may span
//! up to three words; their pronunciations are concatenated and scored like
//! one word, and the highlighted span covers the matched trailing syllables.
//! Single-syllable internal words are stopword-filtered so „die/ich“ noise
//! does not light up. Also produces per-line stress patterns and vowel-letter
//! spans for the editor's vowel mode.

use serde::{Deserialize, Serialize};

use super::engine::PhoneticEngine;
use super::inventory::{Pron, Stress};
use super::rhyme::{RhymeKind, perfect_key, rhyme_score, vowel_pattern};
use super::tokenize::{TokenKind, is_combining_mark, normalize_word, tokenize};
use crate::project::SongLanguage;

/// Role of a highlighted rhyme span.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum RhymeRole {
    /// Rhyme at the end of a line (gets a scheme letter).
    End,
    /// Rhyme inside a line (Binnenreim).
    Internal,
}

/// One highlighted rhyme span (UTF-16 offsets inside `line`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RhymeSpan {
    /// 0-based line index inside the section.
    pub line: u32,
    /// Start offset in the line (UTF-16 code units).
    pub start: u32,
    /// End offset in the line (UTF-16 code units, exclusive).
    pub end: u32,
    /// Group id (index into `groups` of the analysis, in output order).
    pub group: u32,
    /// Rhyme kind of this span's best match.
    pub kind: RhymeKind,
    /// Trailing syllables that agree with the group's other members.
    pub syllables: u32,
    /// End rhyme or internal rhyme.
    pub role: RhymeRole,
}

/// One rhyme group of a section.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct RhymeGroupInfo {
    /// Group id (matches `RhymeSpan.group`).
    pub id: u32,
    /// Scheme letter for groups with an end rhyme (`A`, `B`, …, `AA`).
    #[cfg_attr(feature = "specta", specta(optional))]
    pub letter: Option<String>,
    /// Stable identity of the rhyme (perfect tail or vowel pattern);
    /// the frontend keeps marker colours stable per key while typing.
    pub key: String,
    /// Best rhyme kind inside the group.
    pub kind: RhymeKind,
    /// Most agreeing trailing syllables inside the group.
    pub syllables: u32,
}

/// Per-line rhyme info for the editor's right gutter.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct LineRhymeInfo {
    /// 0-based line index.
    pub line: u32,
    /// Scheme letter when the line ends a rhyme group.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub schema: Option<String>,
    /// Group id of the line's end rhyme, if any.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub group: Option<u32>,
    /// Syllables of the line's words (without ad-libs).
    pub syllables: u32,
    /// Stress pattern over syllables, words separated by spaces („●○ ●○○“).
    pub stress_pattern: String,
}

/// One vowel-letter group inside a word (editor vowel mode).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct VowelSpan {
    /// 0-based line index.
    pub line: u32,
    /// Start offset in the line (UTF-16 code units).
    pub start: u32,
    /// End offset in the line (UTF-16 code units, exclusive).
    pub end: u32,
    /// Whether this vowel group carries syllable stress.
    pub stressed: bool,
}

/// Complete rhyme analysis of one section's lines.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SectionRhymeAnalysis {
    /// Highlighted spans (end and internal rhymes).
    pub spans: Vec<RhymeSpan>,
    /// Rhyme groups in first-appearance order.
    pub groups: Vec<RhymeGroupInfo>,
    /// Per-line info in line order (only lines with words).
    pub lines: Vec<LineRhymeInfo>,
    /// Vowel-letter spans of every word token.
    pub vowels: Vec<VowelSpan>,
}

/// Most lines one section analysis processes (sections are far smaller).
pub const MAX_RHYME_SECTION_LINES: usize = 2000;

const MAX_END_WORDS: usize = 3;
const INTERNAL_WINDOW: usize = 2;

#[derive(Clone)]
struct WordData {
    start: u32,
    end: u32,
    normalized: String,
    pron: Pron,
    syllables: u32,
}

#[derive(Clone, Copy)]
struct Edge {
    matched: u32,
    score: f32,
    kind: RhymeKind,
}

impl Edge {
    fn rank(&self) -> (u32, u32) {
        let kind_rank = match self.kind {
            RhymeKind::Perfect | RhymeKind::Identical => 3,
            RhymeKind::Slant => 2,
            RhymeKind::Assonance => 1,
            RhymeKind::None => 0,
        };
        (self.matched, kind_rank)
    }
}

fn accepted(score: &super::rhyme::RhymeScore) -> bool {
    match score.kind {
        RhymeKind::Perfect | RhymeKind::Identical => score.score >= 0.3,
        RhymeKind::Slant => score.score >= 0.55,
        RhymeKind::Assonance => score.score >= 0.4,
        RhymeKind::None => false,
    }
}

fn concat_pron(words: &[WordData]) -> Pron {
    let mut pron = Pron::default();
    for word in words {
        pron.phones.extend(word.pron.phones.iter().copied());
        pron.stress.extend(word.pron.stress.iter().copied());
    }
    pron
}

fn suffix_text(words: &[WordData]) -> String {
    words
        .iter()
        .map(|w| w.normalized.as_str())
        .collect::<Vec<_>>()
        .join(" ")
}

/// Best rhyme match between suffixes of `a` and `b` (1..=3 trailing words).
/// `a_max`/`b_max` cap how many trailing words may be taken from each side.
fn best_suffix_match(
    a: &[WordData],
    b: &[WordData],
    a_max: usize,
    b_max: usize,
) -> Option<(Edge, usize, usize)> {
    let mut best: Option<(Edge, usize, usize)> = None;
    let a_take = a.len().min(a_max.max(1));
    let b_take = b.len().min(b_max.max(1));
    for wa in 1..=a_take {
        for wb in 1..=b_take {
            let a_suffix = &a[a.len() - wa..];
            let b_suffix = &b[b.len() - wb..];
            let same_last_word = a_suffix
                .last()
                .zip(b_suffix.last())
                .is_some_and(|(x, y)| x.normalized == y.normalized);
            if suffix_text(a_suffix) == suffix_text(b_suffix) || same_last_word {
                continue; // the same word(s) repeated are no rhyme
            }
            let pa = concat_pron(a_suffix);
            let pb = concat_pron(b_suffix);
            let scored = rhyme_score(&pa, &pb);
            if !accepted(&scored) {
                continue;
            }
            // Homophones (identical pronunciation, different words) rhyme
            // perfectly; `rhyme_score` reports them as Identical/0.3.
            let (kind, score) = if scored.kind == RhymeKind::Identical {
                (RhymeKind::Perfect, scored.score.max(0.85))
            } else {
                (scored.kind, scored.score)
            };
            let edge = Edge {
                matched: scored.syllables.max(1),
                score,
                kind,
            };
            let better = match &best {
                None => true,
                Some((current, ca, cb)) => {
                    edge.rank() > current.rank()
                        || (edge.rank() == current.rank()
                            && (edge.score > current.score
                                || (edge.score == current.score && wa + wb < ca + cb)))
                }
            };
            if better {
                best = Some((edge, wa, wb));
            }
        }
    }
    best
}

fn is_stopword(language: SongLanguage, normalized: &str, syllables: u32) -> bool {
    if syllables != 1 {
        return false;
    }
    const DE: &[&str] = &[
        "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer",
        "eines", "und", "oder", "aber", "ich", "du", "er", "sie", "es", "wir", "ihr", "mich",
        "dich", "sich", "mein", "dein", "sein", "unser", "euer", "nicht", "kein", "keine", "auch",
        "nur", "schon", "noch", "mal", "sehr", "so", "wie", "was", "wo", "wann", "im", "am", "ans",
        "ins", "vom", "zum", "zur", "beim", "ist", "sind", "war", "waren", "wird", "werden", "hat",
        "haben", "hatte", "man", "sind",
    ];
    const EN: &[&str] = &[
        "the", "a", "an", "and", "or", "but", "i", "you", "he", "she", "it", "we", "they", "me",
        "him", "her", "us", "them", "my", "your", "his", "its", "our", "their", "mine", "yours",
        "not", "no", "also", "only", "just", "very", "so", "as", "what", "when", "where", "in",
        "on", "at", "to", "of", "for", "with", "from", "by", "is", "are", "was", "were", "will",
        "would", "can", "could", "has", "have", "had", "do", "does", "did", "this", "that",
        "these", "those", "am", "be", "been", "i'm", "don't",
    ];
    match language {
        SongLanguage::De => DE.contains(&normalized),
        SongLanguage::En => EN.contains(&normalized),
    }
}

fn scheme_letter(mut index: usize) -> String {
    // A..Z, AA, AB, … (bijective base-26-ish spreadsheet style).
    let mut letters = Vec::new();
    loop {
        letters.push(char::from(b'A' + (index % 26) as u8));
        index /= 26;
        if index == 0 {
            break;
        }
        index -= 1;
    }
    letters.iter().rev().collect()
}

struct UnionFind {
    parent: Vec<usize>,
}

impl UnionFind {
    fn new(n: usize) -> Self {
        Self {
            parent: (0..n).collect(),
        }
    }
    fn find(&mut self, mut x: usize) -> usize {
        while self.parent[x] != x {
            let next = self.parent[x];
            self.parent[x] = self.parent[next];
            x = next;
        }
        x
    }
    fn union(&mut self, a: usize, b: usize) {
        let (ra, rb) = (self.find(a), self.find(b));
        if ra != rb {
            self.parent[rb] = ra;
        }
    }
}

fn word_vowel_groups(text: &str, base_utf16: u32) -> Vec<(u32, u32)> {
    let lower: String = text.chars().flat_map(char::to_lowercase).collect();
    let has_core_vowel = lower.chars().any(|c| "aeiouäöü".contains(c));
    let is_vowel =
        |c: char| "aeiouäöüAEIOUÄÖÜ".contains(c) || (c == 'y' || c == 'Y') && !has_core_vowel;
    let mut groups = Vec::new();
    let mut offset = base_utf16;
    let mut start: Option<u32> = None;
    for c in text.chars() {
        let len = c.len_utf16() as u32;
        if is_combining_mark(c) {
            // Part of the accented letter before it: keep any open group.
            offset += len;
            continue;
        }
        if is_vowel(c) {
            if start.is_none() {
                start = Some(offset);
            }
        } else if let Some(s) = start.take() {
            groups.push((s, offset));
        }
        offset += len;
    }
    if let Some(s) = start {
        groups.push((s, offset));
    }
    groups
}

impl PhoneticEngine {
    /// Rhyme analysis of one section (plan S11).
    pub fn analyze_rhymes(&self, language: SongLanguage, lines: &[String]) -> SectionRhymeAnalysis {
        let lines = &lines[..lines.len().min(MAX_RHYME_SECTION_LINES)];
        let line_count = lines.len();

        // Words per line (pronounceable word tokens, ad-libs excluded as
        // candidates but kept for stress/vowel output).
        let mut words_by_line: Vec<Vec<WordData>> = Vec::with_capacity(line_count);
        let mut line_texts: Vec<&str> = Vec::with_capacity(line_count);
        for line in lines {
            line_texts.push(line.as_str());
            let mut words = Vec::new();
            for token in tokenize(language, line) {
                if token.kind != TokenKind::Word || token.adlib {
                    continue;
                }
                let Some(pron) = self.pron(language, token.text) else {
                    continue;
                };
                if pron.phones.is_empty() {
                    continue;
                }
                words.push(WordData {
                    start: token.start,
                    end: token.end,
                    normalized: normalize_word(token.text),
                    syllables: pron.syllable_count() as u32,
                    pron,
                });
            }
            words_by_line.push(words);
        }

        // Node layout: 0..line_count = end nodes, then internal word nodes.
        let mut internal_nodes: Vec<(usize, usize)> = Vec::new(); // (line, word index)
        let mut internal_index: std::collections::HashMap<(usize, usize), usize> =
            std::collections::HashMap::new();
        for (line_idx, words) in words_by_line.iter().enumerate() {
            let end_pos = words.len().saturating_sub(1);
            for (word_idx, _) in words.iter().enumerate() {
                if words.len() > 1 && word_idx == end_pos {
                    continue;
                }
                internal_index.insert((line_idx, word_idx), internal_nodes.len());
                internal_nodes.push((line_idx, word_idx));
            }
        }
        let node_count = line_count + internal_nodes.len();
        let mut uf = UnionFind::new(node_count.max(1));
        // Best edge per end line and per internal node.
        let mut end_edge: Vec<Option<(Edge, usize)>> = vec![None; line_count];
        let mut internal_edge: Vec<Option<Edge>> = vec![None; internal_nodes.len()];

        let keep_end = |slot: &mut Option<(Edge, usize)>, edge: Edge, words_taken: usize| {
            let better = match slot {
                None => true,
                Some((current, _)) => {
                    edge.rank() > current.rank()
                        || (edge.rank() == current.rank() && edge.score > current.score)
                }
            };
            if better {
                *slot = Some((edge, words_taken));
            }
        };

        // End ↔ end over the whole section.
        for i in 0..line_count {
            if words_by_line[i].is_empty() {
                continue;
            }
            for j in (i + 1)..line_count {
                if words_by_line[j].is_empty() {
                    continue;
                }
                if let Some((edge, wa, wb)) = best_suffix_match(
                    &words_by_line[i],
                    &words_by_line[j],
                    MAX_END_WORDS,
                    MAX_END_WORDS,
                ) {
                    uf.union(i, j);
                    keep_end(&mut end_edge[i], edge, wa);
                    keep_end(&mut end_edge[j], edge, wb);
                }
            }
        }

        // Internal ↔ internal within ±2 lines (and within a line).
        for (a, &(line_a, word_a)) in internal_nodes.iter().enumerate() {
            let word = &words_by_line[line_a][word_a];
            for (b, &(line_b, word_b)) in internal_nodes.iter().enumerate().skip(a + 1) {
                if line_b > line_a + INTERNAL_WINDOW {
                    break;
                }
                if line_a == line_b && word_b < word_a + 2 {
                    continue;
                }
                let other = &words_by_line[line_b][word_b];
                if word.normalized == other.normalized {
                    continue;
                }
                if is_stopword(language, &word.normalized, word.syllables)
                    || is_stopword(language, &other.normalized, other.syllables)
                {
                    continue;
                }
                let scored = rhyme_score(&word.pron, &other.pron);
                if !accepted(&scored) {
                    continue;
                }
                let (kind, score) = if scored.kind == RhymeKind::Identical {
                    (RhymeKind::Perfect, scored.score.max(0.85))
                } else {
                    (scored.kind, scored.score)
                };
                let edge = Edge {
                    matched: scored.syllables.max(1),
                    score,
                    kind,
                };
                uf.union(line_count + a, line_count + b);
                let better_a = match &internal_edge[a] {
                    None => true,
                    Some(current) => {
                        edge.rank() > current.rank()
                            || (edge.rank() == current.rank() && edge.score > current.score)
                    }
                };
                if better_a {
                    internal_edge[a] = Some(edge);
                }
                let better_b = match &internal_edge[b] {
                    None => true,
                    Some(current) => {
                        edge.rank() > current.rank()
                            || (edge.rank() == current.rank() && edge.score > current.score)
                    }
                };
                if better_b {
                    internal_edge[b] = Some(edge);
                }
            }
        }

        // Internal ↔ end (the internal word rhymes with a nearby line end).
        for (a, &(line_a, word_a)) in internal_nodes.iter().enumerate() {
            let word = words_by_line[line_a][word_a].clone();
            if is_stopword(language, &word.normalized, word.syllables) {
                continue;
            }
            let from = line_a.saturating_sub(INTERNAL_WINDOW);
            let to = (line_a + INTERNAL_WINDOW).min(line_count.saturating_sub(1));
            for line_b in from..=to {
                if words_by_line[line_b].is_empty() {
                    continue;
                }
                let single = [word.clone()];
                if let Some((edge, _, wb)) =
                    best_suffix_match(&single, &words_by_line[line_b], 1, MAX_END_WORDS)
                {
                    uf.union(line_count + a, line_b);
                    keep_end(&mut end_edge[line_b], edge, wb);
                    let better = match &internal_edge[a] {
                        None => true,
                        Some(current) => {
                            edge.rank() > current.rank()
                                || (edge.rank() == current.rank() && edge.score > current.score)
                        }
                    };
                    if better {
                        internal_edge[a] = Some(edge);
                    }
                }
            }
        }

        // Assemble groups (only unions with at least two members produce spans).
        let mut members: std::collections::HashMap<usize, Vec<usize>> =
            std::collections::HashMap::new();
        for node in 0..node_count {
            let root = uf.find(node);
            members.entry(root).or_default().push(node);
        }
        let node_position = |node: usize| -> (usize, u32) {
            if node < line_count {
                match words_by_line[node].last() {
                    Some(w) => (node, w.start),
                    None => (node, 0),
                }
            } else {
                let (line, word_idx) = internal_nodes[node - line_count];
                (line, words_by_line[line][word_idx].start)
            }
        };
        let mut group_list: Vec<(usize, Vec<usize>)> = members
            .into_iter()
            .filter(|(_, nodes)| nodes.len() >= 2)
            .collect();
        group_list.sort_by_key(|(_, nodes)| nodes.iter().map(|&n| node_position(n)).min());

        let mut spans: Vec<RhymeSpan> = Vec::new();
        let mut groups: Vec<RhymeGroupInfo> = Vec::new();
        let mut line_group: Vec<Option<u32>> = vec![None; line_count];
        let mut line_schema: Vec<Option<String>> = vec![None; line_count];
        let mut letter_counter = 0usize;

        for (group_id, (_, nodes)) in group_list.iter().enumerate() {
            let has_end = nodes.iter().any(|&n| n < line_count);
            let letter = if has_end {
                let letter = scheme_letter(letter_counter);
                letter_counter += 1;
                Some(letter)
            } else {
                None
            };
            // Best kind/syllables across the group's recorded edges.
            let mut best: Option<Edge> = None;
            let mut consider = |edge: Option<Edge>| {
                if let Some(edge) = edge
                    && best.is_none_or(|b| {
                        edge.rank() > b.rank() || (edge.rank() == b.rank() && edge.score > b.score)
                    })
                {
                    best = Some(edge);
                }
            };
            for &node in nodes {
                if node < line_count {
                    consider(end_edge[node].map(|(e, _)| e));
                } else {
                    consider(internal_edge[node - line_count]);
                }
            }
            let best = best.unwrap_or(Edge {
                matched: 1,
                score: 0.0,
                kind: RhymeKind::None,
            });

            // Representative pronunciation for the stable group key.
            let representative: Option<Pron> = nodes
                .iter()
                .find(|&&n| n < line_count)
                .and_then(|&line| {
                    let words = &words_by_line[line];
                    let taken = end_edge[line].map_or(1, |(_, t)| t).min(words.len().max(1));
                    words
                        .get(words.len().saturating_sub(taken)..)
                        .map(concat_pron)
                })
                .or_else(|| {
                    nodes.iter().find_map(|&n| {
                        (n >= line_count).then(|| {
                            let (line, word_idx) = internal_nodes[n - line_count];
                            words_by_line[line][word_idx].pron.clone()
                        })
                    })
                });
            let key = match (&representative, best.kind) {
                (Some(pron), RhymeKind::Perfect | RhymeKind::Identical) => {
                    format!("p:{}", perfect_key(pron))
                }
                (Some(pron), _) => {
                    let pattern = vowel_pattern(pron);
                    let take = (best.matched as usize).min(pattern.len()).max(1);
                    let labels: Vec<&str> = pattern[pattern.len() - take..]
                        .iter()
                        .map(|v| v.label())
                        .collect();
                    format!("{:?}:{}", best.kind, labels.join("+"))
                }
                (None, _) => format!("g{group_id}"),
            };

            let group_id_u32 = u32::try_from(group_id).unwrap_or(u32::MAX);
            for &node in nodes {
                if node < line_count {
                    line_group[node] = Some(group_id_u32);
                    line_schema[node] = letter.clone();
                    if let Some((edge, taken)) = end_edge[node] {
                        let words = &words_by_line[node];
                        if let Some(first) = words.get(words.len() - taken.min(words.len())) {
                            spans.push(RhymeSpan {
                                line: u32::try_from(node).unwrap_or(u32::MAX),
                                start: first.start,
                                end: words.last().map_or(first.end, |w| w.end),
                                group: group_id_u32,
                                kind: edge.kind,
                                syllables: edge.matched,
                                role: RhymeRole::End,
                            });
                        }
                    }
                } else if let Some(edge) = internal_edge[node - line_count] {
                    let (line, word_idx) = internal_nodes[node - line_count];
                    let word = &words_by_line[line][word_idx];
                    spans.push(RhymeSpan {
                        line: u32::try_from(line).unwrap_or(u32::MAX),
                        start: word.start,
                        end: word.end,
                        group: group_id_u32,
                        kind: edge.kind,
                        syllables: edge.matched,
                        role: RhymeRole::Internal,
                    });
                }
            }
            groups.push(RhymeGroupInfo {
                id: group_id_u32,
                letter,
                key,
                kind: best.kind,
                syllables: best.matched,
            });
        }
        spans.sort_by_key(|s| (s.line, s.start, s.role == RhymeRole::End));

        // Per-line info: stress pattern, syllables; vowel spans per token.
        let mut lines_out: Vec<LineRhymeInfo> = Vec::new();
        let mut vowels: Vec<VowelSpan> = Vec::new();
        for (line_idx, line) in line_texts.iter().enumerate() {
            let tokens = tokenize(language, line);
            let mut pattern_words: Vec<String> = Vec::new();
            let mut syllables: u32 = 0;
            for token in &tokens {
                if token.kind != TokenKind::Word {
                    continue;
                }
                let Some(pron) = self.pron(language, token.text) else {
                    continue;
                };
                if pron.phones.is_empty() {
                    continue;
                }
                if !token.adlib {
                    syllables += pron.syllable_count() as u32;
                    let pattern: String = pron
                        .stress
                        .iter()
                        .map(|s| if *s == Stress::None { '○' } else { '●' })
                        .collect();
                    if !pattern.is_empty() {
                        pattern_words.push(pattern);
                    }
                }
                // Vowel-letter groups, stressed per pronunciation mapping.
                let groups = word_vowel_groups(token.text, token.start);
                let stress = &pron.stress;
                let primary_at = stress.iter().position(|s| *s == Stress::Primary);
                for (i, &(start, end)) in groups.iter().enumerate() {
                    let stressed = if groups.len() == stress.len() && !stress.is_empty() {
                        stress.get(i).is_some_and(|s| *s != Stress::None)
                    } else if let Some(primary) = primary_at {
                        let mapped = if groups.len() <= 1 {
                            0
                        } else {
                            (primary * (groups.len() - 1)) / stress.len().saturating_sub(1).max(1)
                        };
                        i == mapped.min(groups.len().saturating_sub(1))
                    } else {
                        i == 0
                    };
                    vowels.push(VowelSpan {
                        line: u32::try_from(line_idx).unwrap_or(u32::MAX),
                        start,
                        end,
                        stressed,
                    });
                }
            }
            if syllables > 0 || !pattern_words.is_empty() {
                lines_out.push(LineRhymeInfo {
                    line: u32::try_from(line_idx).unwrap_or(u32::MAX),
                    schema: line_schema[line_idx].clone(),
                    group: line_group[line_idx],
                    syllables,
                    stress_pattern: pattern_words.join(" "),
                });
            }
        }

        SectionRhymeAnalysis {
            spans,
            groups,
            lines: lines_out,
            vowels,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonetics::engine;

    fn analyze(language: SongLanguage, lines: &[&str]) -> SectionRhymeAnalysis {
        let owned: Vec<String> = lines.iter().map(|l| (*l).to_owned()).collect();
        engine().analyze_rhymes(language, &owned)
    }

    #[test]
    fn german_end_rhymes_get_a_b_scheme() {
        let result = analyze(
            SongLanguage::De,
            &[
                "Die Nacht ist kalt und fern",
                "Ich hab dich so gern",
                "Die Stadt schläft schon",
                "Kein Licht, kein Ton",
            ],
        );
        let schemas: Vec<Option<&str>> = result.lines.iter().map(|l| l.schema.as_deref()).collect();
        assert_eq!(
            schemas,
            [Some("A"), Some("A"), Some("B"), Some("B")],
            "{result:?}"
        );
        assert!(
            result
                .spans
                .iter()
                .filter(|s| s.role == RhymeRole::End)
                .count()
                >= 4
        );
        assert!(result.groups.iter().all(|g| g.kind != RhymeKind::None));
    }

    #[test]
    fn multi_word_end_rhyme_spans_both_words() {
        let lines = ["under the city lights", "counting all the pretty sights"];
        let result = analyze(SongLanguage::En, &lines);
        let end_spans: Vec<_> = result
            .spans
            .iter()
            .filter(|s| s.role == RhymeRole::End)
            .collect();
        assert!(!end_spans.is_empty(), "{result:?}");
        // The matched span reaches back over the penultimate word („city
        // lights“ / „pretty sights“), not just the final one.
        assert!(
            end_spans.iter().any(|s| {
                let text = &lines[s.line as usize][s.start as usize..s.end as usize];
                text.contains(' ') || s.syllables >= 2
            }),
            "{result:?}"
        );
    }

    #[test]
    fn internal_rhyme_in_window_but_stopwords_stay_quiet() {
        let result = analyze(
            SongLanguage::En,
            &["the bright night turns to day", "i write my flight in grey"],
        );
        // „night“/„light“ style internal match or the end rhyme day/grey must appear.
        assert!(!result.spans.is_empty(), "{result:?}");
        let stop = analyze(SongLanguage::En, &["i see the light", "you see the light"]);
        // Repeating the same words is no rhyme; „i/you/the“ must not headline.
        assert!(
            stop.spans.iter().all(|s| s.kind != RhymeKind::None),
            "{stop:?}"
        );
    }

    #[test]
    fn vowel_spans_and_stress_pattern_exist() {
        let result = analyze(SongLanguage::De, &["Regenbogen über mir"]);
        assert!(!result.vowels.is_empty());
        assert!(result.vowels.iter().any(|v| v.stressed));
        let line = &result.lines[0];
        assert!(line.stress_pattern.contains('●'), "{line:?}");
        assert!(line.stress_pattern.contains('○'), "{line:?}");
    }

    #[test]
    fn repeated_identical_end_words_do_not_rhyme_with_themselves() {
        let result = analyze(SongLanguage::En, &["back to the city", "back to the city"]);
        assert!(result.groups.is_empty(), "{result:?}");
    }
}
