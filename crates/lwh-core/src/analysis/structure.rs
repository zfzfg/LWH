//! Song-structure segmentation, vocal-space estimation and key detection
//! (plan S06), built on the shared [`AnalysisFeatures`](super::AnalysisFeatures)
//! from the tempo analysis (S05) — no second STFT pass.
//!
//! Pipeline: bar-synchronous aggregation of chroma/timbre/RMS/onset features
//! → self-similarity novelty (checkerboard-style segment-mean distance over
//! 8-bar windows, peak-picked with a 4/8/16-bar length prior) → agglomerative
//! segment clustering into repetition groups → type heuristics (hook, verse,
//! intro/outro, bridge, pre-chorus, drop) with per-section confidence.
//! Vocal space scores one value per beat from vocal-band occupancy, flatness
//! and loudness; the musical key comes from Krumhansl–Schmuckler chroma
//! correlation.

use std::sync::atomic::AtomicBool;

use serde::{Deserialize, Serialize};

use super::{
    AnalysisFeatures, AnalysisProgress, AnalysisStage, CHROMA_BINS, TIMBRE_COEFFS, check_cancelled,
    frame_time_sec,
};
use crate::project::{Grid, SectionKind};
use crate::{Error, Result};

/// Version of the structure cache file name (`<hash>-structure-v<version>.json`).
/// v2 (S06c): long segments are split into phrase-aligned blocks.
/// v3: invalidated alongside `ANALYSIS_ALGO_VERSION` v4 (start-of-song alignment).
pub const STRUCTURE_CACHE_VERSION: u32 = 4;
/// Checkerboard novelty half-window in bars.
const NOVELTY_WINDOW_BARS: usize = 8;
/// Minimum interior segment length in bars (intro/outro may be 2).
const MIN_SEGMENT_BARS: usize = 4;
/// Longest section the analysis proposes; longer stretches without a clear
/// change are split into phrase-aligned blocks (S06c).
const MAX_SEGMENT_BARS: usize = 24;
/// Agglomerative clustering cut-off distance in the combined feature space.
const CLUSTER_DIST_THRESHOLD: f64 = 1.35;

/// A detected song section (kind, bar span, confidence, repetition group).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct DetectedSection {
    /// Heuristic section type.
    pub kind: SectionKind,
    /// 0-based start bar.
    pub start_bar: u32,
    /// Length in bars (≥ 1).
    pub bar_count: u32,
    /// Detection confidence `0..=1`.
    pub confidence: f64,
    /// Repetition group id (sections sharing a cluster), `None` when unique.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub cluster_id: Option<u32>,
}

/// Major/minor mode of an estimated musical key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum KeyMode {
    /// Major key.
    Major,
    /// Minor key.
    Minor,
}

/// Estimated musical key of the whole song.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct KeyEstimate {
    /// Root pitch class (`0` = C … `11` = B).
    pub root: u32,
    /// Major or minor.
    pub mode: KeyMode,
    /// Estimation confidence `0..=1`.
    pub confidence: f64,
}

/// Result of the structure analysis (plan S06).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct StructureAnalysis {
    /// Detected sections forming a gapless bar partition from bar 0 (D10).
    pub sections: Vec<DetectedSection>,
    /// Vocal-space score per beat (`0..=1`, 1 = lots of room for singing),
    /// starting at the first beat of bar 1.
    pub vocal_space: Vec<f64>,
    /// Total number of bars covered (last section ends here).
    pub total_bars: u32,
    /// Estimated musical key, when chroma evidence is strong enough.
    #[cfg_attr(feature = "specta", specta(optional))]
    pub key: Option<KeyEstimate>,
}

/// Cache file name for structure results (`<hash>-structure-v2.json`).
pub fn structure_cache_file_name(hash: &str) -> String {
    let stem = hash
        .rsplit(':')
        .next()
        .unwrap_or(hash)
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect::<String>();
    let stem = if stem.is_empty() {
        "audio"
    } else {
        stem.as_str()
    };
    format!("{stem}-structure-v{STRUCTURE_CACHE_VERSION}.json")
}

/// Cache file name of a structure result for `hash` under `grid` (S14):
/// `<hash>-structure-<grid-fingerprint>-v<n>.json`. The fingerprint covers
/// every field that moves bar lines (tempo map, meter, first downbeat, in
/// microseconds / milli-BPM), so a DSP, `small0` or `final0` grid – or a
/// manual grid edit that keeps the bar count – never reuses a foreign
/// partition.
pub fn structure_cache_file_name_for(hash: &str, grid: &Grid) -> String {
    let mut key = format!(
        "{}/{}/{}/{}",
        (grid.bpm * 1000.0).round() as i64,
        grid.beats_per_bar,
        grid.beat_unit,
        (grid.first_downbeat_sec * 1e6).round() as i64
    );
    for seg in &grid.tempo_segments {
        key.push_str(&format!(
            ";{}/{}/{}",
            seg.start_bar,
            (seg.bpm * 1000.0).round() as i64,
            (seg.start_sec * 1e6).round() as i64
        ));
    }
    let digest = blake3::hash(key.as_bytes()).to_hex();
    let base = structure_cache_file_name(hash);
    let stem = base
        .strip_suffix(&format!("-structure-v{STRUCTURE_CACHE_VERSION}.json"))
        .unwrap_or("audio");
    format!(
        "{stem}-structure-{}-v{STRUCTURE_CACHE_VERSION}.json",
        &digest.as_str()[..12]
    )
}

/// Total bars covered by `duration_sec` under `grid` (last partial bar
/// counts). Piecewise under a tempo map (S06b, D39).
pub fn total_bars_for(grid: &Grid, duration_sec: f64) -> u32 {
    if grid.bpm.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater)
        || duration_sec <= grid.first_downbeat_sec
    {
        return 1;
    }
    let starts = grid.bar_start_times(duration_sec);
    // `bar_start_times` appends the first start at/after the duration.
    (starts.iter().filter(|&&t| t < duration_sec).count() as u32).max(1)
}

/// Bar-synchronous aggregates for one bar.
#[derive(Debug, Clone)]
struct BarFeatures {
    /// Combined distance vector: unit-normalised chroma (12) + z-scored timbre (13) × 0.5.
    vec: Vec<f64>,
    rms: f64,
    onset_density: f64,
    low_energy: f64,
    centroid: f64,
}

fn aggregate_bars(
    features: &AnalysisFeatures,
    grid: &Grid,
    total_bars: usize,
    duration_sec: f64,
) -> Vec<BarFeatures> {
    // Piecewise bar starts (S06b): a frame belongs to the bar whose start
    // time is the greatest start ≤ its time.
    let bar_starts = grid.bar_start_times(duration_sec);
    struct Acc {
        chroma: [f64; CHROMA_BINS],
        timbre: [f64; TIMBRE_COEFFS],
        rms: f64,
        onset: f64,
        low: f64,
        centroid: f64,
        count: f64,
    }
    let mut accs: Vec<Acc> = (0..total_bars)
        .map(|_| Acc {
            chroma: [0.0; CHROMA_BINS],
            timbre: [0.0; TIMBRE_COEFFS],
            rms: 0.0,
            onset: 0.0,
            low: 0.0,
            centroid: 0.0,
            count: 0.0,
        })
        .collect();
    for frame in 0..features.frame_count {
        let t = frame_time_sec(frame as f64, features.sample_rate);
        if bar_starts.first().is_none_or(|&s| t < s) {
            continue;
        }
        let bar_index = bar_starts.partition_point(|&s| s <= t).saturating_sub(1);
        if bar_index >= total_bars {
            continue;
        }
        let acc = &mut accs[bar_index];
        acc.count += 1.0;
        if let Some(row) = features
            .chroma
            .get(frame * CHROMA_BINS..(frame + 1) * CHROMA_BINS)
        {
            for (slot, &value) in acc.chroma.iter_mut().zip(row) {
                *slot += f64::from(value);
            }
        }
        if let Some(row) = features
            .timbre
            .get(frame * TIMBRE_COEFFS..(frame + 1) * TIMBRE_COEFFS)
        {
            for (slot, &value) in acc.timbre.iter_mut().zip(row) {
                *slot += f64::from(value);
            }
        }
        acc.rms += f64::from(features.rms.get(frame).copied().unwrap_or(0.0));
        acc.onset += f64::from(features.onset_total.get(frame).copied().unwrap_or(0.0));
        acc.low += f64::from(features.low_energy.get(frame).copied().unwrap_or(0.0));
        acc.centroid += f64::from(
            features
                .spectral_centroid
                .get(frame)
                .copied()
                .unwrap_or(0.0),
        );
    }

    // Carry empty bars forward so short silences do not create zero vectors.
    let mut bars: Vec<BarFeatures> = Vec::with_capacity(total_bars);
    let mut last: Option<BarFeatures> = None;
    for acc in &accs {
        if acc.count > 0.0 {
            let mut chroma = acc.chroma;
            let norm = chroma.iter().map(|v| v * v).sum::<f64>().sqrt();
            if norm > 1e-12 {
                chroma.iter_mut().for_each(|v| *v /= norm);
            }
            let mut timbre_mean = acc.timbre;
            timbre_mean.iter_mut().for_each(|v| *v /= acc.count);
            let mut vec = Vec::with_capacity(CHROMA_BINS + TIMBRE_COEFFS);
            vec.extend_from_slice(&chroma);
            vec.extend(timbre_mean.iter().map(|v| v * 0.5));
            let bf = BarFeatures {
                vec,
                rms: acc.rms / acc.count,
                onset_density: acc.onset / acc.count,
                low_energy: acc.low / acc.count,
                centroid: acc.centroid / acc.count,
            };
            last = Some(bf.clone());
            bars.push(bf);
        } else if let Some(prev) = &last {
            bars.push(prev.clone());
        } else {
            bars.push(BarFeatures {
                vec: vec![0.0; CHROMA_BINS + TIMBRE_COEFFS],
                rms: 0.0,
                onset_density: 0.0,
                low_energy: 0.0,
                centroid: 0.0,
            });
        }
    }

    // Z-score the timbre block across bars (chroma is already unit-norm).
    let dim = CHROMA_BINS + TIMBRE_COEFFS;
    for c in CHROMA_BINS..dim {
        let mean = bars.iter().map(|b| b.vec[c]).sum::<f64>() / bars.len().max(1) as f64;
        let var = bars
            .iter()
            .map(|b| (b.vec[c] - mean) * (b.vec[c] - mean))
            .sum::<f64>()
            / bars.len().max(1) as f64;
        let sd = var.sqrt().max(1e-6);
        for b in &mut bars {
            b.vec[c] = (b.vec[c] - mean) / sd;
        }
    }
    bars
}

fn segment_mean(bars: &[BarFeatures], range: std::ops::Range<usize>) -> Vec<f64> {
    let dim = CHROMA_BINS + TIMBRE_COEFFS;
    let mut mean = vec![0.0f64; dim];
    let n = (range.end.saturating_sub(range.start)).max(1) as f64;
    for b in &bars[range] {
        for (i, v) in b.vec.iter().enumerate() {
            mean[i] += v;
        }
    }
    mean.iter_mut().for_each(|v| *v /= n);
    mean
}

fn euclid(a: &[f64], b: &[f64]) -> f64 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y) * (x - y))
        .sum::<f64>()
        .sqrt()
}

/// Novelty curve: distance between the mean feature vectors of the bars
/// before and after each boundary (a checkerboard-kernel novelty on the
/// self-similarity matrix, collapsed to segment means), plus a loudness-jump
/// term. Index `k` is the boundary before bar `k` (`1..N`).
fn novelty_curve(bars: &[BarFeatures]) -> Vec<f64> {
    let n = bars.len();
    let mut novelty = vec![0.0; n + 1];
    for (k, slot) in novelty
        .iter_mut()
        .enumerate()
        .skip(1)
        .take(n.saturating_sub(1))
    {
        let left = (k.saturating_sub(NOVELTY_WINDOW_BARS))..k;
        let right = k..(k + NOVELTY_WINDOW_BARS).min(n);
        let dist = euclid(&segment_mean(bars, left), &segment_mean(bars, right));
        let rms_of = |range: std::ops::Range<usize>| -> f64 {
            let count = (range.end - range.start).max(1) as f64;
            bars[range].iter().map(|b| b.rms).sum::<f64>() / count
        };
        let (l, r) = (
            rms_of(k.saturating_sub(NOVELTY_WINDOW_BARS)..k),
            rms_of(k..(k + NOVELTY_WINDOW_BARS).min(n)),
        );
        let jump = ((r + 1e-6) / (l + 1e-6)).ln().abs();
        *slot = dist + 0.6 * jump;
    }
    novelty
}

fn percentile(sorted: &[f64], q: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() - 1) as f64 * q).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

/// Greedy peak-picking on the novelty curve with the 4/8/16 length prior:
/// boundaries are taken strongest-first, interior segments stay ≥ 4 bars
/// (2 at the edges for intro/outro), then each boundary may shift by one bar
/// when that lands both neighbours on multiples of four.
fn pick_boundaries(novelty: &[f64], total_bars: usize) -> Vec<usize> {
    if total_bars < 2 * MIN_SEGMENT_BARS {
        return Vec::new();
    }
    let mut values: Vec<f64> = novelty[1..total_bars].to_vec();
    values.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let median = percentile(&values, 0.5);
    let p90 = percentile(&values, 0.9);
    let threshold = median + 0.4 * (p90 - median);

    // Only local maxima (±2 bars) are boundary candidates; the shoulders of
    // a true peak must not become boundaries of their own.
    let mut candidates: Vec<usize> = (1..total_bars)
        .filter(|&k| {
            let lo = k.saturating_sub(2);
            let hi = (k + 2).min(total_bars);
            novelty[lo..=hi].iter().all(|&v| novelty[k] >= v)
        })
        .collect();
    candidates.sort_by(|&a, &b| {
        novelty[b]
            .partial_cmp(&novelty[a])
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut accepted: Vec<usize> = Vec::new();
    for k in candidates {
        if novelty[k] < threshold {
            break;
        }
        if k < 2 || total_bars - k < 2 {
            continue;
        }
        let mut ok = true;
        for &b in &accepted {
            let dist = k.abs_diff(b);
            let edge_seg =
                b == k.min(b) && (k < MIN_SEGMENT_BARS || total_bars - k < MIN_SEGMENT_BARS);
            if dist < MIN_SEGMENT_BARS && !edge_seg {
                ok = false;
                break;
            }
            if dist < 2 {
                ok = false;
                break;
            }
        }
        if ok {
            accepted.push(k);
        }
    }
    accepted.sort_unstable();

    // Length prior: nudge a boundary by ±1 bar onto a multiple of four when
    // the novelty there is nearly as strong.
    let seg_len_score = |start: usize, end: usize| -> i32 {
        let len = end - start;
        if len.is_multiple_of(4) {
            2
        } else if len.is_multiple_of(2) {
            1
        } else {
            0
        }
    };
    let boundaries = |list: &[usize], idx: usize, val: usize| -> (usize, usize) {
        let start = if idx == 0 { 0 } else { list[idx - 1] };
        let end = if idx + 1 >= list.len() {
            total_bars
        } else {
            list[idx + 1]
        };
        let _ = val;
        (start, end)
    };
    for i in 0..accepted.len() {
        let (start, end) = boundaries(&accepted, i, accepted[i]);
        let cur = accepted[i];
        let cur_score = seg_len_score(start, cur) + seg_len_score(cur, end);
        for alt in [cur.saturating_sub(1), cur + 1] {
            if alt < 2 || alt + 2 > total_bars || alt == cur {
                continue;
            }
            let alt_score = seg_len_score(start, alt) + seg_len_score(alt, end);
            if alt_score > cur_score && novelty[alt] >= novelty[cur] * 0.75 {
                accepted[i] = alt;
                break;
            }
        }
    }
    accepted.sort_unstable();
    accepted.dedup();
    accepted
}

/// Splits segments longer than [`MAX_SEGMENT_BARS`] (S06c).
///
/// Loop-based beats often change too little for the novelty threshold, which
/// left 40+ bar "verses" — useless for writing, where verses are 8–16 bars.
/// A long segment is cut at the phrase-aligned bar (multiple of 4 from its
/// start, both parts ≥ 8 bars) with the strongest novelty; multiples of 8
/// and 16 get a bonus so a uniform loop falls into 16-bar blocks. Repeats
/// until every segment fits.
fn split_long_segments(
    mut boundaries: Vec<usize>,
    novelty: &[f64],
    total_bars: usize,
) -> Vec<usize> {
    let max_novelty = novelty.iter().copied().fold(0.0f64, f64::max).max(1e-9);
    loop {
        let mut edges = Vec::with_capacity(boundaries.len() + 2);
        edges.push(0);
        edges.extend(boundaries.iter().copied());
        edges.push(total_bars);
        let Some((start, end)) = edges
            .windows(2)
            .map(|w| (w[0], w[1]))
            .find(|&(start, end)| end - start > MAX_SEGMENT_BARS)
        else {
            break;
        };
        let mut best: Option<(f64, usize)> = None;
        let mut offset = 8;
        while start + offset + 8 <= end {
            let k = start + offset;
            let phrase_bonus = if offset.is_multiple_of(16) {
                0.3
            } else if offset.is_multiple_of(8) {
                0.15
            } else {
                0.0
            };
            let score = novelty.get(k).copied().unwrap_or(0.0) / max_novelty + phrase_bonus;
            if best.is_none_or(|(s, _)| score > s) {
                best = Some((score, k));
            }
            offset += 4;
        }
        let Some((_, cut)) = best else {
            break;
        };
        boundaries.push(cut);
        boundaries.sort_unstable();
    }
    boundaries
}

/// One candidate segment before typing.
#[derive(Debug, Clone)]
struct Segment {
    start: usize,
    len: usize,
    mean_vec: Vec<f64>,
    /// Segment means of (onset density, low-band energy, spectral centroid).
    aux: [f64; 3],
    energy: f64,
    cluster: Option<u32>,
    kind: Option<SectionKind>,
    confidence: f64,
}

/// Agglomerative clustering (average linkage on segment-mean distance) into
/// repetition groups; returns a cluster id per segment (`Some` only when the
/// group has ≥ 2 segments).
fn cluster_segments(segments: &[Segment]) -> Vec<Option<u32>> {
    let mut groups: Vec<Vec<usize>> = segments.iter().enumerate().map(|(i, _)| vec![i]).collect();
    loop {
        let mut best: Option<(usize, usize, f64)> = None;
        for a in 0..groups.len() {
            for b in (a + 1)..groups.len() {
                let mut sum = 0.0f64;
                let mut count = 0.0f64;
                for &sa in &groups[a] {
                    for &sb in &groups[b] {
                        sum += euclid(&segments[sa].mean_vec, &segments[sb].mean_vec);
                        count += 1.0;
                    }
                }
                let dist = sum / count.max(1.0);
                if best.is_none_or(|(_, _, d)| dist < d) {
                    best = Some((a, b, dist));
                }
            }
        }
        match best {
            Some((a, b, dist)) if dist <= CLUSTER_DIST_THRESHOLD && groups.len() > 1 => {
                let other = groups.remove(b);
                groups[a].extend(other);
            }
            _ => break,
        }
    }
    // Stable ids by first occurrence; singletons stay unclustered.
    groups.sort_by_key(|g| *g.iter().min().unwrap_or(&0));
    let mut result = vec![None; segments.len()];
    let mut next_id = 0u32;
    for group in &groups {
        if group.len() >= 2 {
            for &idx in group {
                result[idx] = Some(next_id);
            }
            next_id += 1;
        }
    }
    result
}

fn median_of(values: &[f64]) -> f64 {
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    percentile(&sorted, 0.5)
}

/// Type heuristics (plan S06): repeated high-energy cluster → hook, repeated
/// longer/quieter → verse, quiet unique edges → intro/outro, short segment
/// before a hook → pre-chorus, unique second-half segment → bridge,
/// energy peak → drop. Order matters; each segment is typed once.
fn classify_segments(segments: &mut [Segment], total_bars: usize) {
    if segments.is_empty() {
        return;
    }
    let energies: Vec<f64> = segments.iter().map(|s| s.energy).collect();
    let median_energy = median_of(&energies);

    // Repetition groups by cluster id.
    let mut cluster_members: Vec<Vec<usize>> = Vec::new();
    let mut cluster_ids: Vec<u32> = Vec::new();
    for (i, seg) in segments.iter().enumerate() {
        if let Some(id) = seg.cluster {
            if let Some(pos) = cluster_ids.iter().position(|&c| c == id) {
                cluster_members[pos].push(i);
            } else {
                cluster_ids.push(id);
                cluster_members.push(vec![i]);
            }
        }
    }
    let cluster_energy = |members: &[usize]| -> f64 {
        members.iter().map(|&i| segments[i].energy).sum::<f64>() / members.len().max(1) as f64
    };
    let cluster_bars =
        |members: &[usize]| -> usize { members.iter().map(|&i| segments[i].len).sum() };

    // Hook: most repeated cluster, ties broken by energy then total bars.
    let hook_cluster = cluster_members
        .iter()
        .enumerate()
        .filter(|(_, m)| m.len() >= 2)
        .max_by(|(ai, a), (bi, b)| {
            let key = |m: &[usize]| (m.len(), cluster_energy(m), cluster_bars(m));
            key(a)
                .partial_cmp(&key(b))
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(ai.cmp(bi))
        })
        .map(|(i, _)| cluster_ids[i]);
    if let Some(id) = hook_cluster {
        let members =
            cluster_members[cluster_ids.iter().position(|&c| c == id).unwrap_or(0)].clone();
        for i in members {
            segments[i].kind = Some(SectionKind::Hook);
            segments[i].confidence = (segments[i].confidence + 0.08).min(0.95);
        }
    }

    // Drop: uniquely loudest untyped segment well above the median energy.
    let drop_idx = segments
        .iter()
        .enumerate()
        .filter(|(_, s)| s.kind.is_none())
        .max_by(|a, b| {
            a.1.energy
                .partial_cmp(&b.1.energy)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(i, _)| i);
    if let Some(i) = drop_idx {
        let s = &segments[i];
        if s.energy > median_energy * 1.45 && s.energy > 0.0 {
            segments[i].kind = Some(SectionKind::Drop);
            segments[i].confidence = (segments[i].confidence + 0.05).min(0.95);
        }
    }

    // Intro / outro: unique, quiet edges.
    let n = segments.len();
    if n > 1 {
        if segments[0].kind.is_none()
            && segments[0].cluster.is_none()
            && segments[0].energy <= median_energy * 1.05
        {
            segments[0].kind = Some(SectionKind::Intro);
        }
        if segments[n - 1].kind.is_none()
            && segments[n - 1].cluster.is_none()
            && segments[n - 1].energy <= median_energy * 1.05
        {
            segments[n - 1].kind = Some(SectionKind::Outro);
        }
    }

    // Pre-chorus: short untyped segment directly before a hook.
    for i in 0..segments.len().saturating_sub(1) {
        if segments[i].kind.is_none()
            && segments[i + 1].kind == Some(SectionKind::Hook)
            && segments[i].len <= 8
            && segments[i].len >= 2
        {
            segments[i].kind = Some(SectionKind::PreChorus);
        }
    }

    // Bridge: longest remaining unique segment starting in the second half.
    let half = total_bars / 2;
    let bridge_idx = segments
        .iter()
        .enumerate()
        .filter(|(_, s)| s.kind.is_none() && s.cluster.is_none() && s.start >= half)
        .max_by_key(|(_, s)| s.len)
        .map(|(i, _)| i);
    if let Some(i) = bridge_idx {
        segments[i].kind = Some(SectionKind::Bridge);
    }

    // Everything else (repeated or not) reads as a verse.
    for seg in segments.iter_mut() {
        if seg.kind.is_none() {
            seg.kind = Some(SectionKind::Verse);
        }
    }
}

/// Krumhansl–Kessler key profiles (major, natural minor).
const MAJOR_PROFILE: [f64; 12] = [
    6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const MINOR_PROFILE: [f64; 12] = [
    6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

fn pearson(a: &[f64; 12], b: &[f64; 12]) -> f64 {
    let mean = |v: &[f64; 12]| v.iter().sum::<f64>() / 12.0;
    let (ma, mb) = (mean(a), mean(b));
    let (mut num, mut da, mut db) = (0.0, 0.0, 0.0);
    for i in 0..12 {
        num += (a[i] - ma) * (b[i] - mb);
        da += (a[i] - ma).powi(2);
        db += (b[i] - mb).powi(2);
    }
    if da <= 1e-12 || db <= 1e-12 {
        0.0
    } else {
        num / (da.sqrt() * db.sqrt())
    }
}

/// Krumhansl–Schmuckler key estimate over the aggregated chroma.
fn estimate_key(features: &AnalysisFeatures) -> Option<KeyEstimate> {
    let mut chroma = [0.0f64; CHROMA_BINS];
    for frame in 0..features.frame_count {
        if let Some(row) = features
            .chroma
            .get(frame * CHROMA_BINS..(frame + 1) * CHROMA_BINS)
        {
            for (slot, &value) in chroma.iter_mut().zip(row) {
                *slot += f64::from(value);
            }
        }
    }
    if chroma.iter().sum::<f64>() <= 1e-9 {
        return None;
    }
    let mut scored: Vec<(u32, KeyMode, f64)> = Vec::new();
    for root in 0..12u32 {
        for (mode, profile) in [
            (KeyMode::Major, &MAJOR_PROFILE),
            (KeyMode::Minor, &MINOR_PROFILE),
        ] {
            let mut rotated = [0.0f64; 12];
            for i in 0..12 {
                rotated[i] = profile[(i + 12 - root as usize) % 12];
            }
            scored.push((root, mode, pearson(&chroma, &rotated)));
        }
    }
    scored.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    let (root, mode, best) = scored[0];
    let second = scored.get(1).map(|s| s.2).unwrap_or(0.0);
    let confidence =
        ((best.clamp(0.0, 1.0)) * 0.55 + (best - second).clamp(0.0, 1.0) * 0.9).clamp(0.0, 1.0);
    Some(KeyEstimate {
        root,
        mode,
        confidence,
    })
}

/// Vocal-space score per beat (`0..=1`, 1 = much room for singing): music
/// that already fills the vocal band loudly and densely leaves less space.
fn vocal_space_per_beat(features: &AnalysisFeatures, grid: &Grid, duration_sec: f64) -> Vec<f64> {
    if grid.bpm.partial_cmp(&0.0) != Some(std::cmp::Ordering::Greater) {
        return Vec::new();
    }
    // Piecewise beat starts (S06b).
    let mut beat_times: Vec<f64> = Vec::new();
    let mut beat_index = 0i64;
    while beat_times.len() <= 1_000_000 {
        let t = grid.beat_time_sec(beat_index);
        if t >= duration_sec {
            break;
        }
        beat_times.push(t);
        beat_index += 1;
    }
    let beat_count = beat_times.len().max(1);
    let mut ratio = vec![0.0f64; beat_count];
    let mut flatness = vec![0.0f64; beat_count];
    let mut loud = vec![0.0f64; beat_count];
    let mut counts = vec![0.0f64; beat_count];
    for frame in 0..features.frame_count {
        let t = frame_time_sec(frame as f64, features.sample_rate);
        if beat_times.first().is_none_or(|&s| t < s) {
            continue;
        }
        let idx = beat_times.partition_point(|&s| s <= t).saturating_sub(1);
        if idx >= beat_count {
            continue;
        }
        ratio[idx] += f64::from(features.vocal_ratio.get(frame).copied().unwrap_or(0.0));
        flatness[idx] += f64::from(features.vocal_flatness.get(frame).copied().unwrap_or(0.0));
        loud[idx] += f64::from(features.rms.get(frame).copied().unwrap_or(0.0));
        counts[idx] += 1.0;
    }
    for i in 0..beat_count {
        if counts[i] > 0.0 {
            ratio[i] /= counts[i];
            flatness[i] /= counts[i];
            loud[i] /= counts[i];
        }
    }
    let mut sorted_loud = loud.clone();
    sorted_loud.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let p95 = percentile(&sorted_loud, 0.95).max(1e-9);

    let raw: Vec<f64> = (0..beat_count)
        .map(|i| {
            let loud_rel = (loud[i] / p95).clamp(0.0, 1.0);
            (0.60 * (1.0 - ratio[i].clamp(0.0, 1.0))
                + 0.25 * (1.0 - flatness[i].clamp(0.0, 1.0))
                + 0.15 * (1.0 - loud_rel))
                .clamp(0.0, 1.0)
        })
        .collect();
    // Three-beat smoothing.
    (0..beat_count)
        .map(|i| {
            let lo = i.saturating_sub(1);
            let hi = (i + 2).min(beat_count);
            raw[lo..hi].iter().sum::<f64>() / (hi - lo) as f64
        })
        .collect()
}

/// Analyses pre-extracted features for song structure under `grid`.
pub fn analyze_structure_features(
    features: &AnalysisFeatures,
    grid: &Grid,
    duration_sec: f64,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<StructureAnalysis> {
    if grid.bpm <= 0.0 || grid.beats_per_bar == 0 {
        return Err(Error::InvalidArgument(
            "invalid grid for structure analysis".into(),
        ));
    }
    if features.frame_count < 16 {
        return Err(Error::CorruptFile("audio is too short to analyse".into()));
    }
    on_progress(AnalysisProgress {
        stage: AnalysisStage::DetectingSections,
        percent: 40,
    });
    check_cancelled(cancel)?;

    let total_bars = total_bars_for(grid, duration_sec) as usize;
    let bars = aggregate_bars(features, grid, total_bars, duration_sec);
    let novelty = novelty_curve(&bars);
    let mut base_boundaries = pick_boundaries(&novelty, total_bars);
    // Align/insert boundaries for verified tempo-map transitions (B16) so
    // an intro or contrasting section in its own tempo never bleeds across
    // the drop into the neighbouring section.
    for seg in grid.tempo_segments.iter().skip(1) {
        let b = seg.start_bar as usize;
        if b < 2 || total_bars.saturating_sub(b) < 2 {
            continue;
        }
        if let Some(pos) = base_boundaries.iter().position(|&k| k.abs_diff(b) <= 2) {
            let prev = if pos > 0 { base_boundaries[pos - 1] } else { 0 };
            let next = base_boundaries.get(pos + 1).copied().unwrap_or(total_bars);
            if b.saturating_sub(prev) >= 2 && next.saturating_sub(b) >= 2 {
                base_boundaries[pos] = b;
            }
        } else {
            let pos = base_boundaries.partition_point(|&k| k < b);
            let prev = if pos > 0 { base_boundaries[pos - 1] } else { 0 };
            let next = base_boundaries.get(pos).copied().unwrap_or(total_bars);
            let min_left = if pos == 0 { 2 } else { MIN_SEGMENT_BARS };
            let min_right = if pos == base_boundaries.len() {
                2
            } else {
                MIN_SEGMENT_BARS
            };
            if b.saturating_sub(prev) >= min_left && next.saturating_sub(b) >= min_right {
                base_boundaries.insert(pos, b);
            }
        }
    }
    base_boundaries.sort_unstable();
    base_boundaries.dedup();
    let boundaries = split_long_segments(base_boundaries, &novelty, total_bars);

    let mut spans: Vec<(usize, usize)> = Vec::new();
    let mut start = 0usize;
    for &b in &boundaries {
        spans.push((start, b - start));
        start = b;
    }
    spans.push((start, total_bars - start));

    let max_novelty = novelty.iter().copied().fold(0.0f64, f64::max).max(1e-9);
    let mut segments: Vec<Segment> = spans
        .iter()
        .map(|&(s, len)| {
            let range = s..(s + len);
            let energy = bars[range.clone()].iter().map(|b| b.rms).sum::<f64>() / len.max(1) as f64;
            let left_n = if s > 0 { novelty[s] / max_novelty } else { 0.5 };
            let right_n = if s + len < total_bars {
                novelty[s + len] / max_novelty
            } else {
                0.5
            };
            let aux_mean = |pick: &dyn Fn(&BarFeatures) -> f64| -> f64 {
                bars[range.clone()].iter().map(pick).sum::<f64>() / len.max(1) as f64
            };
            Segment {
                start: s,
                len,
                mean_vec: segment_mean(&bars, range.clone()),
                aux: [
                    aux_mean(&|b| b.onset_density),
                    aux_mean(&|b| b.low_energy),
                    aux_mean(&|b| b.centroid),
                ],
                energy,
                cluster: None,
                kind: None,
                confidence: (0.45 + 0.45 * (left_n + right_n) / 2.0).clamp(0.35, 0.95),
            }
        })
        .collect();

    // Fold the auxiliary bar features (onset density, low-band energy,
    // spectral centroid) into the segment vectors as z-scored dimensions so
    // clustering also hears density/brightness, not only pitch and timbre.
    for dim in 0..3 {
        let mean = segments.iter().map(|s| s.aux[dim]).sum::<f64>() / segments.len().max(1) as f64;
        let var = segments
            .iter()
            .map(|s| (s.aux[dim] - mean).powi(2))
            .sum::<f64>()
            / segments.len().max(1) as f64;
        let sd = var.sqrt().max(1e-9);
        for seg in &mut segments {
            seg.mean_vec.push((seg.aux[dim] - mean) / sd * 0.4);
        }
    }

    let clusters = cluster_segments(&segments);
    for (seg, cluster) in segments.iter_mut().zip(&clusters) {
        seg.cluster = *cluster;
    }
    classify_segments(&mut segments, total_bars);

    on_progress(AnalysisProgress {
        stage: AnalysisStage::EstimatingVocalSpace,
        percent: 75,
    });
    check_cancelled(cancel)?;
    let vocal_space = vocal_space_per_beat(features, grid, duration_sec);

    on_progress(AnalysisProgress {
        stage: AnalysisStage::EstimatingKey,
        percent: 90,
    });
    check_cancelled(cancel)?;
    let key = estimate_key(features);

    let sections: Vec<DetectedSection> = segments
        .iter()
        .map(|s| DetectedSection {
            kind: s.kind.unwrap_or(SectionKind::Verse),
            start_bar: s.start as u32,
            bar_count: s.len.max(1) as u32,
            confidence: s.confidence,
            cluster_id: s.cluster,
        })
        .collect();

    on_progress(AnalysisProgress {
        stage: AnalysisStage::EstimatingKey,
        percent: 100,
    });
    Ok(StructureAnalysis {
        sections,
        vocal_space,
        total_bars: total_bars as u32,
        key,
    })
}

/// Analyses a 22 050 Hz mono buffer for song structure under a known grid.
pub fn analyze_structure(
    samples: &[f32],
    sample_rate: u32,
    grid: &Grid,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<StructureAnalysis> {
    let features = super::extract_features(samples, sample_rate, cancel, on_progress)?;
    let duration_sec = samples.len() as f64 / f64::from(sample_rate.max(1));
    analyze_structure_features(&features, grid, duration_sec, cancel, on_progress)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::GridSource;
    use std::sync::atomic::AtomicBool;

    const SR: u32 = 22_050;

    #[test]
    fn total_bars_respects_tempo_segments() {
        // S06b: 8 bars at 120 BPM (2 s/bar) from 0.5 s, then 60 BPM (4 s/bar);
        // at 24.5 s ten bars have started (16.5 s and 20.5 s in segment 1).
        let grid = Grid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.5,
            source: GridSource::Analysis,
            locked: false,
            tempo_segments: vec![
                crate::project::TempoSegment {
                    start_bar: 0,
                    bpm: 120.0,
                    start_sec: 0.5,
                },
                crate::project::TempoSegment {
                    start_bar: 8,
                    bpm: 60.0,
                    start_sec: 16.5,
                },
            ],
        };
        assert_eq!(total_bars_for(&grid, 24.5), 10);
        assert_eq!(total_bars_for(&grid, 16.5), 8);
    }

    fn test_grid() -> Grid {
        Grid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.4,
            source: GridSource::Analysis,
            locked: false,
            tempo_segments: vec![],
        }
    }

    /// MIDI note → frequency.
    fn freq(midi: f64) -> f64 {
        440.0 * (2.0f64).powf((midi - 69.0) / 12.0)
    }

    /// Adds one chord bar: root-relative semitone offsets with `harmonics`
    /// weights, plus kick clicks on the beats (amplitude by `drum`).
    #[allow(clippy::too_many_arguments)]
    fn add_chord_bar(
        samples: &mut [f32],
        bar_start_sec: f64,
        root_midi: f64,
        offsets: &[f64],
        harmonics: &[f64],
        amp: f64,
        drum_amp: f64,
        phase_seed: f64,
    ) {
        let bar_sec = 2.0; // 120 BPM, 4/4
        let start = (bar_start_sec * SR as f64).round() as usize;
        let len = (bar_sec * SR as f64) as usize;
        for i in 0..len {
            if start + i >= samples.len() {
                break;
            }
            let t = i as f64 / SR as f64;
            let mut value = 0.0f64;
            for &off in offsets {
                let fundamental = freq(root_midi + off);
                for (h, &w) in harmonics.iter().enumerate() {
                    let f = fundamental * (h as f64 + 1.0);
                    if f < 9_000.0 {
                        value += w * (2.0 * std::f64::consts::PI * f * t + phase_seed).sin();
                    }
                }
            }
            // gentle per-bar envelope
            let envelope = (std::f64::consts::PI * t / bar_sec).sin().sqrt();
            samples[start + i] += (value * amp * envelope * 0.25) as f32;
            // kick on every beat
            let beat_len = (0.12 * SR as f64) as usize;
            let pos_in_bar = i % (SR as usize / 2);
            if pos_in_bar < beat_len {
                let bt = pos_in_bar as f64 / SR as f64;
                samples[start + i] += (drum_amp
                    * (2.0 * std::f64::consts::PI * 95.0 * bt).sin()
                    * (-bt * 30.0).exp()) as f32;
            }
        }
    }

    struct Pattern {
        roots: [f64; 4],
        harmonics: &'static [f64],
        amp: f64,
        drum: f64,
        register: f64,
    }

    /// Synthetic song A8 B16 C8 B16 C8 bars at 120 BPM (plan S06 test shape).
    fn synthetic_song() -> Vec<f32> {
        // A: quiet, low register, soft sine chords (C major family, 48 = C3).
        let a = Pattern {
            roots: [48.0, 45.0, 41.0, 43.0],
            harmonics: &[1.0, 0.25],
            amp: 0.5,
            drum: 0.25,
            register: 0.0,
        };
        // B: mid register, brighter, F-major family roots.
        let b = Pattern {
            roots: [53.0, 46.0, 41.0, 48.0],
            harmonics: &[1.0, 0.6, 0.3],
            amp: 0.7,
            drum: 0.4,
            register: 12.0,
        };
        // C: loud hook, high register, rich harmonics, G-major family roots.
        let c = Pattern {
            roots: [55.0, 48.0, 43.0, 50.0],
            harmonics: &[1.0, 0.85, 0.5, 0.25],
            amp: 1.0,
            drum: 0.8,
            register: 12.0,
        };
        let plan: [(&Pattern, usize); 5] = [(&a, 8), (&b, 16), (&c, 8), (&b, 16), (&c, 8)];
        let total_bars: usize = plan.iter().map(|(_, n)| n).sum();
        let grid = test_grid();
        let duration = grid.first_downbeat_sec + total_bars as f64 * 2.0;
        let mut samples = vec![0.0f32; (duration * SR as f64) as usize];
        let mut bar = 0usize;
        for (pattern, bars) in &plan {
            for j in 0..*bars {
                let root = pattern.roots[j % 4] + pattern.register;
                add_chord_bar(
                    &mut samples,
                    grid.first_downbeat_sec + bar as f64 * 2.0,
                    root,
                    &[0.0, 4.0, 7.0],
                    pattern.harmonics,
                    pattern.amp,
                    pattern.drum,
                    bar as f64 * 1.7,
                );
                bar += 1;
            }
        }
        samples
    }

    fn analyse(samples: &[f32]) -> StructureAnalysis {
        let cancel = AtomicBool::new(false);
        analyze_structure(samples, SR, &test_grid(), &cancel, &mut |_| {}).unwrap()
    }

    #[test]
    fn cache_name_is_colon_safe() {
        assert_eq!(
            structure_cache_file_name("blake3:abc123"),
            "abc123-structure-v4.json"
        );
    }

    #[test]
    fn structure_cache_name_depends_on_the_grid() {
        let grid = test_grid();
        let a = structure_cache_file_name_for("blake3:abc123", &grid);
        assert!(
            a.starts_with("abc123-structure-") && a.ends_with("-v4.json"),
            "{a}"
        );
        assert_eq!(
            a,
            structure_cache_file_name_for("blake3:abc123", &grid.clone())
        );
        let shifted = Grid {
            first_downbeat_sec: grid.first_downbeat_sec + 0.02,
            ..grid.clone()
        };
        let faster = Grid {
            bpm: grid.bpm + 1.0,
            ..grid.clone()
        };
        let mut segmented = grid.clone();
        segmented.tempo_segments = vec![
            crate::project::TempoSegment {
                start_bar: 0,
                bpm: grid.bpm,
                start_sec: grid.first_downbeat_sec,
            },
            crate::project::TempoSegment {
                start_bar: 4,
                bpm: grid.bpm * 0.9,
                start_sec: 10.0,
            },
        ];
        for other in [shifted, faster, segmented] {
            assert_ne!(a, structure_cache_file_name_for("blake3:abc123", &other));
        }
    }

    #[test]
    fn detects_synthetic_sections_clusters_and_hook() {
        let samples = synthetic_song();
        let result = analyse(&samples);
        let spans: Vec<(u32, u32)> = result
            .sections
            .iter()
            .map(|s| (s.start_bar, s.bar_count))
            .collect();
        let kinds: Vec<SectionKind> = result.sections.iter().map(|s| s.kind).collect();
        // Boundaries within ±1 bar of the scripted 8/24/32/48.
        let expected_starts = [0u32, 8, 24, 32, 48];
        assert_eq!(
            result.sections.len(),
            5,
            "sections {spans:?} kinds {kinds:?} clusters {:?}",
            result
                .sections
                .iter()
                .map(|s| s.cluster_id)
                .collect::<Vec<_>>()
        );
        for (i, &want) in expected_starts.iter().enumerate() {
            let got = result.sections[i].start_bar;
            assert!(
                got.abs_diff(want) <= 1,
                "section {i} start {got} vs {want} ({spans:?})"
            );
        }
        // Gapless partition ending at the total bar count.
        assert_eq!(result.sections[0].start_bar, 0);
        for w in result.sections.windows(2) {
            assert_eq!(w[0].start_bar + w[0].bar_count, w[1].start_bar);
        }
        let last = result.sections.last().unwrap();
        assert_eq!(last.start_bar + last.bar_count, result.total_bars);
        // The loud repeated C sections are the hook and share a cluster;
        // the repeated B sections share theirs.
        assert_eq!(result.sections[2].kind, SectionKind::Hook, "{kinds:?}");
        assert_eq!(result.sections[4].kind, SectionKind::Hook, "{kinds:?}");
        assert_eq!(
            result.sections[2].cluster_id, result.sections[4].cluster_id,
            "hook sections must cluster together"
        );
        assert!(
            result.sections[2].cluster_id.is_some()
                && result.sections[1].cluster_id == result.sections[3].cluster_id,
            "verse sections must cluster together: {:?}",
            result
                .sections
                .iter()
                .map(|s| s.cluster_id)
                .collect::<Vec<_>>()
        );
        assert_eq!(result.sections[1].kind, SectionKind::Verse, "{kinds:?}");
        assert_eq!(result.sections[0].kind, SectionKind::Intro, "{kinds:?}");
        for s in &result.sections {
            assert!(
                (0.0..=1.0).contains(&s.confidence),
                "confidence {}",
                s.confidence
            );
        }
        assert_eq!(result.vocal_space.len(), 224, "56 bars × 4 beats");
        assert!(result.vocal_space.iter().all(|v| (0.0..=1.0).contains(v)));
    }

    #[test]
    fn vocal_space_separates_vocal_band_tone_from_out_of_band_tones() {
        // Loud 800 Hz tone: everything sits in the vocal band -> little room.
        let mut in_band = vec![0.0f32; (20.0 * SR as f64) as usize];
        for (i, s) in in_band.iter_mut().enumerate() {
            let t = i as f64 / SR as f64;
            *s = (0.7 * (2.0 * std::f64::consts::PI * 800.0 * t).sin()) as f32;
        }
        let crowded = analyse(&in_band);
        let crowded_mean =
            crowded.vocal_space.iter().sum::<f64>() / crowded.vocal_space.len().max(1) as f64;

        // 120 Hz + 5.5 kHz only: the vocal band is free -> much room.
        let mut out_band = vec![0.0f32; (20.0 * SR as f64) as usize];
        for (i, s) in out_band.iter_mut().enumerate() {
            let t = i as f64 / SR as f64;
            *s = (0.45 * (2.0 * std::f64::consts::PI * 120.0 * t).sin()
                + 0.45 * (2.0 * std::f64::consts::PI * 5_500.0 * t).sin()) as f32;
        }
        let free = analyse(&out_band);
        let free_mean = free.vocal_space.iter().sum::<f64>() / free.vocal_space.len().max(1) as f64;

        assert!(
            crowded_mean < 0.45,
            "in-band mean vocal space {crowded_mean}"
        );
        assert!(free_mean > 0.55, "out-of-band mean vocal space {free_mean}");
    }

    #[test]
    fn estimates_c_major_key() {
        let samples = synthetic_song();
        let result = analyse(&samples);
        // The synthetic song combines C/F/G families around C major; the
        // estimate must at least be a major key with usable confidence.
        let key = result.key.expect("key estimate");
        assert_eq!(key.mode, KeyMode::Major, "key {key:?}");
        assert!(
            [0u32, 5, 7].contains(&key.root),
            "root {} (C/F/G family expected)",
            key.root
        );
        assert!(key.confidence > 0.2, "confidence {}", key.confidence);
    }

    #[test]
    fn long_uniform_stretches_split_into_phrase_blocks() {
        // S06c regression: a loop beat without novelty peaks used to yield one
        // 44-bar "verse". Flat novelty → 16-bar blocks from the segment start.
        let flat = vec![0.1; 56];
        let cuts = split_long_segments(vec![6, 50], &flat, 55);
        assert_eq!(cuts, vec![6, 22, 38, 50]);
        // A real change inside the stretch wins over the phrase bonus.
        let mut peaked = flat.clone();
        peaked[18] = 1.0;
        let cuts = split_long_segments(vec![6, 50], &peaked, 55);
        assert!(cuts.contains(&18), "novelty peak used: {cuts:?}");
        let edges: Vec<usize> = std::iter::once(0)
            .chain(cuts.iter().copied())
            .chain(std::iter::once(55))
            .collect();
        assert!(
            edges.windows(2).all(|w| w[1] - w[0] <= MAX_SEGMENT_BARS),
            "{cuts:?}"
        );
        // Short songs and already short sections stay untouched.
        assert_eq!(split_long_segments(vec![8], &flat, 20), vec![8]);
    }

    #[test]
    fn tempo_segment_transition_places_intro_boundary() {
        // B16 regression: a 4-bar faster intro segment followed by a steady main
        // section aligns a section boundary to `tempo_segments[1].start_bar`.
        let mut samples = vec![0.0f32; (28.0 * SR as f64) as usize];
        // 4 bars of quiet 120 BPM chord intro, then 100 BPM drums from bar 4.
        let grid = Grid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.2,
            source: GridSource::Analysis,
            locked: false,
            tempo_segments: vec![
                crate::project::TempoSegment {
                    start_bar: 0,
                    bpm: 120.0,
                    start_sec: 0.2,
                },
                crate::project::TempoSegment {
                    start_bar: 4,
                    bpm: 100.0,
                    start_sec: 8.2,
                },
            ],
        };
        let bar_starts = grid.bar_start_times(28.0);
        for (bar, &bar_sec) in bar_starts
            .iter()
            .take(bar_starts.len().saturating_sub(1))
            .enumerate()
        {
            let amp = if bar < 4 { 0.25 } else { 0.85 };
            let drum = if bar < 4 { 0.0 } else { 0.8 };
            let root = if bar < 4 { 48.0 } else { 55.0 };
            add_chord_bar(
                &mut samples,
                bar_sec,
                root,
                &[0.0, 4.0, 7.0],
                &[1.0, 0.6],
                amp,
                drum,
                bar as f64,
            );
        }
        let cancel = AtomicBool::new(false);
        let result = analyze_structure(&samples, SR, &grid, &cancel, &mut |_| {}).unwrap();
        assert!(
            result.sections.len() >= 2,
            "expected intro separated from main section: {:?}",
            result.sections
        );
        assert_eq!(result.sections[0].start_bar, 0);
        assert_eq!(
            result.sections[0].bar_count, 4,
            "intro should end at tempo transition bar 4: {:?}",
            result.sections
        );
        assert_eq!(result.sections[0].kind, SectionKind::Intro);
    }

    #[test]
    fn short_audio_yields_single_section() {
        let samples = synthetic_song();
        let short = &samples[..(6.0 * SR as f64) as usize];
        let result = analyse(short);
        assert_eq!(result.sections.len(), 1);
        assert_eq!(result.sections[0].start_bar, 0);
        assert_eq!(result.sections[0].bar_count, result.total_bars);
    }

    #[test]
    fn invalid_grid_is_rejected() {
        let samples = synthetic_song();
        let mut grid = test_grid();
        grid.bpm = 0.0;
        let cancel = AtomicBool::new(false);
        let err = analyze_structure(&samples, SR, &grid, &cancel, &mut |_| {}).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::InvalidArgument);
    }
}
