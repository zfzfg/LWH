//! Tempo, beat-grid and meter analysis on the 22 050 Hz mono buffer (plan S05, D08/D09).
//!
//! Pipeline: STFT (2048-point Hann window, hop 256) → log-mel spectrum (96 bands)
//! and spectral-flux onset envelopes (total / low band for kicks / high band for
//! snares and hats) → tempo tempogram (autocorrelation, 50–220 BPM, log-normal
//! prior) → Ellis-style dynamic-programming beat tracking for the strongest
//! tempo candidates (including ×2, ÷2, ×⅔ variants) → robust fit of a constant
//! grid (IRLS with outlier rejection, BPM snapped to whole/half values when the
//! fit barely changes) → meter/downbeat choice scored on low-band onsets.
//! Structure and vocal-space features (S06) reuse [`AnalysisFeatures`].

use std::sync::atomic::{AtomicBool, Ordering};

use num_complex::Complex;
use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};

use crate::{Error, Result};

pub mod beat_this;
pub mod structure;

pub use beat_this::{AnalysisMethod, MlModelVariant};

/// STFT window size in samples.
pub const FFT_SIZE: usize = 2048;
/// STFT hop size in samples.
pub const HOP_SIZE: usize = 256;
/// Number of log-mel bands.
pub const MEL_BANDS: usize = 96;
/// Algorithm version; part of the on-disk analysis cache file name.
/// v2 (S06b): results carry `tempo_segments` (variable-tempo detection).
/// v3 (S06c): half-tempo tactus check, 4/4 preferred over 2/4, segment bar
/// phase from the global bar lines.
/// v4: chroma boundary novelty, independent intro-segment downbeat phase,
/// gap-aware segment boundary refinement and near-zero opening beat preservation.
pub const ANALYSIS_ALGO_VERSION: u32 = 4;
/// Lowest tempo considered by the tempogram (BPM).
pub const MIN_BPM: f64 = 50.0;
/// Highest tempo considered by the tempogram (BPM).
pub const MAX_BPM: f64 = 220.0;

/// Stage of a grid analysis, sent to the UI over a progress channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum AnalysisStage {
    /// STFT and onset-envelope extraction.
    ComputingFeatures,
    /// Tempogram / tempo-candidate estimation.
    EstimatingTempo,
    /// Dynamic-programming beat tracking.
    TrackingBeats,
    /// Robust constant-grid fit.
    FittingGrid,
    /// Meter and downbeat detection.
    DetectingMeter,
    /// Song-structure segmentation over bar-synchronous features (S06).
    DetectingSections,
    /// Vocal-space estimation per beat (S06).
    EstimatingVocalSpace,
    /// Musical key estimation (S06, optional).
    EstimatingKey,
}

/// Progress update emitted while analysing a beat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AnalysisProgress {
    /// Current analysis step.
    pub stage: AnalysisStage,
    /// Overall percentage `0..=100`.
    pub percent: u32,
}

/// One tempo hypothesis with its score (`0..=1` typical range).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct BpmCandidate {
    /// Tempo in beats per minute.
    pub bpm: f64,
    /// Normalised hypothesis score.
    pub score: f64,
}

/// Result of the grid analysis: constant tempo, meter and first downbeat.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct GridAnalysis {
    /// Detected tempo in beats per minute (counts the grid's beat unit, D09).
    pub bpm: f64,
    /// Beats (numerator) per bar.
    pub beats_per_bar: u32,
    /// Beat unit (denominator: 2, 4 or 8).
    pub beat_unit: u32,
    /// Position of the first downbeat (bar 1, beat 1) in seconds.
    pub first_downbeat_sec: f64,
    /// Overall confidence `0..=1`.
    pub confidence: f64,
    /// Ranked tempo hypotheses, best first (includes octave/half variants).
    pub bpm_candidates: Vec<BpmCandidate>,
    /// Tempo stability `0..=1` (1 = perfectly steady click).
    pub tempo_stability: f64,
    /// Detected tempo segments when the tempo changes during the track
    /// (S06b); empty = one constant tempo at `bpm`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tempo_segments: Vec<crate::project::TempoSegment>,
    /// Analyser that produced this grid (S14); caches written before S14
    /// deserialize as `dsp`.
    #[serde(default)]
    pub method: AnalysisMethod,
}

impl GridAnalysis {
    /// Converts the analysis into the project's musical grid.
    pub fn into_grid(self) -> crate::project::Grid {
        crate::project::Grid {
            bpm: self.bpm,
            beats_per_bar: self.beats_per_bar,
            beat_unit: self.beat_unit,
            first_downbeat_sec: self.first_downbeat_sec,
            source: crate::project::GridSource::Analysis,
            locked: false,
            tempo_segments: self.tempo_segments,
        }
    }
}

/// Features shared by grid analysis (S05) and structure analysis (S06).
#[derive(Debug, Clone)]
pub struct AnalysisFeatures {
    /// Sample rate of the analysed buffer in Hz.
    pub sample_rate: u32,
    /// STFT hop size in samples.
    pub hop_size: usize,
    /// Number of STFT frames.
    pub frame_count: usize,
    /// Total spectral-flux onset envelope (one value per frame).
    pub onset_total: Vec<f32>,
    /// Low-band (< 150 Hz) spectral-flux onset envelope (kick/downbeat cues).
    pub onset_low: Vec<f32>,
    /// High-band (≥ 3 kHz) spectral-flux onset envelope (snare/hat cues).
    pub onset_high: Vec<f32>,
    /// Low-band (< 150 Hz) magnitude sum per frame (kick/bass energy; the
    /// sustained-energy complement of `onset_low`, used for meter detection
    /// and reusable as bass energy in S06).
    pub low_energy: Vec<f32>,
    /// Log-mel spectrum, flattened as `frame * MEL_BANDS + band`.
    pub mel: Vec<f32>,
    /// Per-frame RMS level.
    pub rms: Vec<f32>,
    /// Chroma (12 pitch classes), flattened as `frame * 12 + pitch_class`
    /// (pitch class 0 = C) using spectral magnitudes (S06).
    pub chroma: Vec<f32>,
    /// MFCC-style timbre coefficients (13 per frame, DCT-II of the log-mel
    /// row), flattened as `frame * TIMBRE_COEFFS + coeff` (S06).
    pub timbre: Vec<f32>,
    /// Spectral centroid in Hz per frame (S06).
    pub spectral_centroid: Vec<f32>,
    /// Share of spectral magnitude in the vocal band 300 Hz–3 kHz per frame
    /// (`0..=1`); high values leave little room for singing (S06 vocal space).
    pub vocal_ratio: Vec<f32>,
    /// Spectral flatness inside the vocal band per frame (`0..=1`; noise-like
    /// content is dense, tonal content is sparse) (S06 vocal space).
    pub vocal_flatness: Vec<f32>,
}

/// Number of MFCC-style timbre coefficients stored per frame (S06).
pub const TIMBRE_COEFFS: usize = 13;
/// Number of chroma pitch classes stored per frame (S06).
pub const CHROMA_BINS: usize = 12;

impl AnalysisFeatures {
    /// Seconds per STFT frame step.
    pub fn frame_period_sec(&self) -> f64 {
        self.hop_size as f64 / f64::from(self.sample_rate)
    }

    /// Duration covered by the analysed buffer in seconds.
    pub fn duration_sec(&self) -> f64 {
        self.frame_count as f64 * self.frame_period_sec()
    }
}

fn check_cancelled(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Relaxed) {
        return Err(Error::Cancelled);
    }
    Ok(())
}

fn hz_to_mel(hz: f64) -> f64 {
    2595.0 * (1.0 + hz / 700.0).log10()
}

fn mel_to_hz(mel: f64) -> f64 {
    700.0 * (10f64.powf(mel / 2595.0) - 1.0)
}

/// Builds triangular log-mel filter weights over FFT bins (`MEL_BANDS × bins`).
fn mel_filterbank(sample_rate: u32, bins: usize) -> Vec<f32> {
    let nyquist = f64::from(sample_rate) / 2.0;
    let low = hz_to_mel(20.0);
    let high = hz_to_mel(nyquist.min(8_000.0));
    let points: Vec<f64> = (0..=MEL_BANDS + 1)
        .map(|i| mel_to_hz(low + (high - low) * i as f64 / (MEL_BANDS + 1) as f64))
        .collect();
    let mut weights = vec![0.0f32; MEL_BANDS * bins];
    for band in 0..MEL_BANDS {
        let (left, centre, right) = (points[band], points[band + 1], points[band + 2]);
        for bin in 0..bins {
            let freq = bin as f64 * f64::from(sample_rate) / (2.0 * (bins - 1) as f64);
            let w = if freq >= left && freq <= centre {
                (freq - left) / (centre - left).max(f64::EPSILON)
            } else if freq > centre && freq <= right {
                (right - freq) / (right - centre).max(f64::EPSILON)
            } else {
                0.0
            };
            weights[band * bins + bin] = w as f32;
        }
    }
    weights
}

/// Extracts STFT-based features from a mono buffer.
///
/// `on_progress` receives coarse stage updates; `cancel` aborts between frames.
pub fn extract_features(
    samples: &[f32],
    sample_rate: u32,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<AnalysisFeatures> {
    if sample_rate == 0 {
        return Err(Error::InvalidArgument(
            "analysis sample rate must be > 0".into(),
        ));
    }
    if samples.len() < HOP_SIZE {
        return Err(Error::CorruptFile("audio is too short to analyse".into()));
    }
    on_progress(AnalysisProgress {
        stage: AnalysisStage::ComputingFeatures,
        percent: 5,
    });

    let bins = FFT_SIZE / 2 + 1;
    let mut planner = RealFftPlanner::<f32>::default();
    let fft = planner.plan_fft_forward(FFT_SIZE);
    let mut spectrum = fft.make_output_vec();
    let window: Vec<f32> = (0..FFT_SIZE)
        .map(|i| {
            let phase = std::f32::consts::PI * i as f32 / (FFT_SIZE - 1) as f32;
            -phase.cos() * 0.5 + 0.5
        })
        .collect();
    let mel_weights = mel_filterbank(sample_rate, bins);
    let low_max_bin = (150.0 * FFT_SIZE as f64 / f64::from(sample_rate)) as usize;
    let high_min_bin = (3_000.0 * FFT_SIZE as f64 / f64::from(sample_rate)) as usize;

    let frame_count = (samples.len().saturating_sub(FFT_SIZE) / HOP_SIZE + 1).max(1);
    let mut time_buf = vec![0.0f32; FFT_SIZE];
    let mut magnitudes = vec![0.0f32; bins];
    let mut prev_magnitudes: Option<Vec<f32>> = None;

    let mut onset_total = Vec::with_capacity(frame_count);
    let mut onset_low = Vec::with_capacity(frame_count);
    let mut onset_high = Vec::with_capacity(frame_count);
    let mut low_energy = Vec::with_capacity(frame_count);
    let mut mel = Vec::with_capacity(frame_count * MEL_BANDS);
    let mut rms = Vec::with_capacity(frame_count);
    let mut chroma = Vec::with_capacity(frame_count * CHROMA_BINS);
    let mut timbre = Vec::with_capacity(frame_count * TIMBRE_COEFFS);
    let mut spectral_centroid = Vec::with_capacity(frame_count);
    let mut vocal_ratio = Vec::with_capacity(frame_count);
    let mut vocal_flatness = Vec::with_capacity(frame_count);
    // FFT-bin pitch-class table for the chroma fold (50 Hz–5 kHz only).
    let vocal_min_bin = (300.0 * FFT_SIZE as f64 / f64::from(sample_rate)) as usize;
    let vocal_max_bin = ((3_000.0 * FFT_SIZE as f64 / f64::from(sample_rate)) as usize).min(bins);
    let chroma_bin: Vec<Option<usize>> = (0..bins)
        .map(|bin| {
            let freq = bin as f64 * f64::from(sample_rate) / (2.0 * (bins - 1) as f64);
            if freq < 50.0 || freq > 5_000.0 || bin == 0 {
                None
            } else {
                let midi = (69.0 + 12.0 * (freq / 440.0).log2()).round() as i32;
                Some(midi.rem_euclid(12) as usize)
            }
        })
        .collect();

    for frame in 0..frame_count {
        if frame % 64 == 0 {
            check_cancelled(cancel)?;
            let pct = 5 + ((frame as f64 / frame_count as f64) * 25.0) as u32;
            on_progress(AnalysisProgress {
                stage: AnalysisStage::ComputingFeatures,
                percent: pct.min(30),
            });
        }
        let start = frame * HOP_SIZE;
        time_buf.iter_mut().for_each(|v| *v = 0.0);
        let mut sum_sq = 0.0f64;
        for (i, slot) in time_buf.iter_mut().enumerate() {
            let idx = start + i;
            let sample = if idx < samples.len() {
                let s = samples[idx];
                sum_sq += f64::from(s) * f64::from(s);
                s
            } else {
                0.0
            };
            *slot = sample * window[i];
        }
        rms.push((sum_sq / FFT_SIZE as f64).sqrt() as f32);

        fft.process(&mut time_buf, &mut spectrum)
            .map_err(|e| Error::InvalidArgument(format!("STFT failed: {e}")))?;
        for (bin, slot) in magnitudes.iter_mut().enumerate() {
            *slot = spectrum
                .get(bin)
                .copied()
                .unwrap_or(Complex::new(0.0, 0.0))
                .norm()
                / FFT_SIZE as f32;
        }

        low_energy.push(magnitudes[..low_max_bin.min(bins)].iter().sum());

        if let Some(prev) = &prev_magnitudes {
            let mut total = 0.0f32;
            let mut low = 0.0f32;
            let mut high = 0.0f32;
            for bin in 0..bins {
                let diff = (magnitudes[bin] - prev[bin]).max(0.0);
                total += diff;
                if bin < low_max_bin {
                    low += diff;
                } else if bin >= high_min_bin {
                    high += diff;
                }
            }
            onset_total.push(total);
            onset_low.push(low);
            onset_high.push(high);
        } else {
            onset_total.push(0.0);
            onset_low.push(0.0);
            onset_high.push(0.0);
        }

        let mut mel_row = [0.0f32; MEL_BANDS];
        for band in 0..MEL_BANDS {
            let row = &mel_weights[band * bins..(band + 1) * bins];
            let energy: f32 = row.iter().zip(&magnitudes).map(|(w, m)| w * m).sum();
            let value = (1.0 + energy * 100.0).ln();
            mel_row[band] = value;
            mel.push(value);
        }
        // S06 features from the same spectrum (no second STFT): chroma fold,
        // MFCC-style timbre (DCT-II of the log-mel row), spectral centroid and
        // vocal-band occupancy/flatness.
        let mut chroma_row = [0.0f32; CHROMA_BINS];
        let mut centroid_num = 0.0f64;
        let mut mag_total = 0.0f64;
        let mut vocal_mag = 0.0f64;
        let mut vocal_log_sum = 0.0f64;
        for (bin, &mag) in magnitudes.iter().enumerate() {
            let m = f64::from(mag);
            mag_total += m;
            let freq = bin as f64 * f64::from(sample_rate) / (2.0 * (bins - 1) as f64);
            centroid_num += freq * m;
            if let Some(pc) = chroma_bin[bin] {
                chroma_row[pc] += mag;
            }
            if (vocal_min_bin..vocal_max_bin).contains(&bin) {
                vocal_mag += m;
                vocal_log_sum += (m + 1e-9).ln();
            }
        }
        chroma.extend_from_slice(&chroma_row);
        spectral_centroid.push(if mag_total > 1e-12 {
            (centroid_num / mag_total) as f32
        } else {
            0.0
        });
        vocal_ratio.push(if mag_total > 1e-12 {
            (vocal_mag / mag_total).clamp(0.0, 1.0) as f32
        } else {
            0.0
        });
        let vocal_bins = vocal_max_bin.saturating_sub(vocal_min_bin).max(1) as f64;
        let vocal_mean = vocal_mag / vocal_bins;
        vocal_flatness.push(if vocal_mean > 1e-12 {
            ((vocal_log_sum / vocal_bins).exp() / vocal_mean).clamp(0.0, 1.0) as f32
        } else {
            0.0
        });
        for coeff in 0..TIMBRE_COEFFS {
            let mut sum = 0.0f32;
            for (band, &value) in mel_row.iter().enumerate() {
                let angle =
                    std::f32::consts::PI * (band as f32 + 0.5) * coeff as f32 / MEL_BANDS as f32;
                sum += value * angle.cos();
            }
            timbre.push(sum / (MEL_BANDS as f32).sqrt());
        }
        prev_magnitudes = Some(magnitudes.clone());
    }

    Ok(AnalysisFeatures {
        sample_rate,
        hop_size: HOP_SIZE,
        frame_count,
        onset_total,
        onset_low,
        onset_high,
        low_energy,
        mel,
        rms,
        chroma,
        timbre,
        spectral_centroid,
        vocal_ratio,
        vocal_flatness,
    })
}

/// Robustly normalises an envelope: subtract the median, scale by the 95th
/// percentile and clip to `0..=1.5`.
fn normalise_envelope(values: &[f32]) -> Vec<f32> {
    if values.is_empty() {
        return Vec::new();
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let median = sorted[sorted.len() / 2];
    let p95 = sorted[((sorted.len() - 1) as f64 * 0.95) as usize];
    let scale = (p95 - median).max(1e-9);
    values
        .iter()
        .map(|v| ((v - median) / scale).clamp(0.0, 1.5))
        .collect()
}

/// Interpolates an envelope at a (fractional) frame position.
fn envelope_at(values: &[f32], frame: f64) -> f32 {
    if values.is_empty() {
        return 0.0;
    }
    if frame <= 0.0 {
        return values[0];
    }
    let last = (values.len() - 1) as f64;
    if frame >= last {
        return values[values.len() - 1];
    }
    let lo = frame.floor() as usize;
    let frac = (frame - lo as f64) as f32;
    values[lo] * (1.0 - frac) + values[lo + 1] * frac
}

/// Sample offset of a frame's flux peak relative to its window start.
///
/// A click at time `t` first enters the Hann window at low weight, so the
/// spectral-flux peak occurs when the click sits at roughly 90 % of the window
/// (measured on isolated synthetic clicks: window centre − 37 ms at 22 050 Hz
/// with a 2048 window). Frame times must use this offset, not the centre.
const FLUX_PEAK_OFFSET: f64 = 0.9 * FFT_SIZE as f64;

fn frame_time_sec(frame: f64, sample_rate: u32) -> f64 {
    (frame * HOP_SIZE as f64 + FLUX_PEAK_OFFSET) / f64::from(sample_rate)
}

fn sec_to_frame(sec: f64, sample_rate: u32) -> f64 {
    (sec * f64::from(sample_rate) - FLUX_PEAK_OFFSET) / HOP_SIZE as f64
}

/// Frame coordinate whose Hann-window centre falls at `sec` (matches `rms`,
/// `low_energy` and `chroma`).
fn energy_sec_to_frame(sec: f64, sample_rate: u32) -> f64 {
    (sec * f64::from(sample_rate) - (FFT_SIZE / 2) as f64) / HOP_SIZE as f64
}

fn beat_rms_in(features: &AnalysisFeatures, sec: f64, window_sec: f64) -> f64 {
    if features.rms.is_empty() {
        return 0.0;
    }
    let lo = (energy_sec_to_frame(sec - 0.02, features.sample_rate).floor() as isize)
        .clamp(0, features.rms.len() as isize - 1) as usize;
    let hi = (energy_sec_to_frame(sec + window_sec.clamp(0.06, 0.22), features.sample_rate).ceil()
        as isize)
        .clamp(lo as isize, features.rms.len() as isize - 1) as usize;
    features.rms[lo..=hi]
        .iter()
        .map(|&v| f64::from(v))
        .fold(0.0f64, f64::max)
}

fn chroma_mean_in(
    features: &AnalysisFeatures,
    start_sec: f64,
    end_sec: f64,
) -> Option<[f64; CHROMA_BINS]> {
    if features.frame_count == 0 || end_sec <= start_sec {
        return None;
    }
    let lo = (energy_sec_to_frame(start_sec, features.sample_rate).ceil() as isize).max(0) as usize;
    let hi = (energy_sec_to_frame(end_sec, features.sample_rate).floor() as isize)
        .clamp(-1, features.frame_count as isize - 1);
    if hi < lo as isize {
        return None;
    }
    let mut sum = [0.0f64; CHROMA_BINS];
    for frame in lo..=(hi as usize) {
        if let Some(row) = features
            .chroma
            .get(frame * CHROMA_BINS..(frame + 1) * CHROMA_BINS)
        {
            for (slot, &val) in sum.iter_mut().zip(row) {
                *slot += f64::from(val);
            }
        }
    }
    let norm = sum.iter().map(|v| v * v).sum::<f64>().sqrt();
    if norm <= 1e-6 {
        return None;
    }
    sum.iter_mut().for_each(|v| *v /= norm);
    Some(sum)
}

fn chroma_change_at(features: &AnalysisFeatures, sec: f64, period_sec: f64) -> f64 {
    let span = (period_sec * 0.85).max(0.12);
    let Some(before) = chroma_mean_in(features, sec - span, sec - 0.015) else {
        return 0.0;
    };
    let Some(after) = chroma_mean_in(features, sec, sec + span) else {
        return 0.0;
    };
    let dist_sq: f64 = before
        .iter()
        .zip(&after)
        .map(|(a, b)| (a - b) * (a - b))
        .sum();
    (dist_sq.sqrt() / std::f64::consts::SQRT_2).clamp(0.0, 1.0)
}

fn percentile_f64(values: &[f64], q: f64) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let idx = ((sorted.len() - 1) as f64 * q).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

/// Log-normal tempo prior centred near 115 BPM (weak: ±1 octave ≈ ×0.61).
fn tempo_prior(bpm: f64) -> f64 {
    let octaves = (bpm / 115.0).log2();
    (-octaves * octaves / (2.0 * 0.9 * 0.9)).exp()
}

/// Autocorrelation tempogram over 50–220 BPM (0.5 BPM steps).
///
/// Returns `(bpm, score)` pairs sorted by score descending; score combines the
/// normalised autocorrelation with the log-normal prior.
fn tempogram(onset: &[f32], fps: f64) -> Vec<(f64, f64)> {
    let mean = if onset.is_empty() {
        0.0
    } else {
        onset.iter().map(|v| f64::from(*v)).sum::<f64>() / onset.len() as f64
    };
    let centred: Vec<f64> = onset.iter().map(|v| f64::from(*v) - mean).collect();
    let energy: f64 = centred.iter().map(|v| v * v).sum();
    if energy <= 0.0 {
        return Vec::new();
    }
    let mut scores = Vec::new();
    let mut bpm = MIN_BPM;
    while bpm <= MAX_BPM + f64::EPSILON {
        let lag = fps * 60.0 / bpm;
        let lag_i = lag.round() as usize;
        let mut sum = 0.0f64;
        if lag_i > 0 && lag_i < centred.len() {
            for i in lag_i..centred.len() {
                sum += centred[i] * centred[i - lag_i];
            }
            sum /= (centred.len() - lag_i) as f64;
        }
        let normalised = (sum / (energy / centred.len() as f64)).clamp(-1.0, 1.0);
        scores.push((bpm, normalised * tempo_prior(bpm)));
        bpm += 0.5;
    }
    scores.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scores
}

/// Strong-onset peaks of a normalised envelope (local maxima above `threshold`).
fn onset_peaks(onset: &[f32], threshold: f32) -> Vec<(usize, f32)> {
    let mut peaks = Vec::new();
    for i in 1..onset.len().saturating_sub(1) {
        let v = onset[i];
        if v >= threshold && v >= onset[i - 1] && v >= onset[i + 1] {
            if let Some(last) = peaks.last_mut() {
                let (idx, mag): &mut (usize, f32) = last;
                if i - *idx <= 2 {
                    if v > *mag {
                        *idx = i;
                        *mag = v;
                    }
                    continue;
                }
            }
            peaks.push((i, v));
        }
    }
    peaks
}

/// Ellis (2007) dynamic-programming beat tracking for a given tempo period.
///
/// Returns beat frame positions (ascending). `tightness` penalises deviations
/// from the expected period quadratically in log space.
fn track_beats_dp(onset: &[f32], period_frames: f64, tightness: f64) -> Vec<usize> {
    let n = onset.len();
    if n == 0 || period_frames < 2.0 {
        return Vec::new();
    }
    let min_step = (period_frames * 0.5).ceil().max(1.0) as usize;
    let max_step = (period_frames * 1.5).floor().max(min_step as f64) as usize;
    let mut dp = vec![f32::NEG_INFINITY; n];
    let mut back = vec![usize::MAX; n];
    for i in 0..n {
        let mut best = onset[i];
        let mut best_prev = usize::MAX;
        let lo = i.saturating_sub(max_step);
        for (prev, &prev_dp) in dp
            .iter()
            .enumerate()
            .take(i.saturating_sub(min_step - 1))
            .skip(lo)
        {
            if prev_dp == f32::NEG_INFINITY {
                continue;
            }
            let step = (i - prev) as f64;
            let dev = (step / period_frames).ln();
            let penalty = (tightness * dev * dev) as f32;
            let candidate = prev_dp - penalty + onset[i];
            if candidate > best {
                best = candidate;
                best_prev = prev;
            }
        }
        dp[i] = best;
        back[i] = best_prev;
    }
    // Best ending beat inside the final period window.
    let window_start = n.saturating_sub(period_frames.ceil().max(1.0) as usize);
    let mut end = window_start;
    for i in window_start..n {
        if dp[i] > dp[end] {
            end = i;
        }
    }
    let mut beats = Vec::new();
    let mut cursor = end;
    loop {
        beats.push(cursor);
        let prev = back[cursor];
        if prev == usize::MAX {
            break;
        }
        cursor = prev;
    }
    beats.reverse();
    beats
}

/// Parabolic interpolation of an envelope peak (frame ± neighbours) → fractional frame.
fn refined_frame(onset: &[f32], frame: usize) -> f64 {
    if frame == 0 || frame + 1 >= onset.len() {
        return frame as f64;
    }
    let (a, b, c) = (onset[frame - 1], onset[frame], onset[frame + 1]);
    let denom = a - 2.0 * b + c;
    if denom.abs() < 1e-12 {
        return frame as f64;
    }
    let offset = 0.5 * (a - c) / denom;
    frame as f64 + f64::from(offset.clamp(-1.0, 1.0))
}

/// A fitted constant grid over tracked beats.
#[derive(Debug, Clone)]
struct GridFit {
    /// Beat period in seconds.
    period_sec: f64,
    /// Time of beat 0 (the smallest beat index used in the fit).
    first_beat_sec: f64,
    /// RMS residual of the fit in seconds.
    rms_sec: f64,
    /// Number of beats kept after outlier rejection.
    kept_beats: usize,
}

/// Weighted linear fit `t = first + k * period` with IRLS-style outlier
/// rejection and beat-index reassignment (handles a missed beat mid-track).
fn fit_constant_grid(times: &[f64]) -> Option<GridFit> {
    if times.len() < 4 {
        return None;
    }
    // Initial period from the median interval.
    let mut intervals: Vec<f64> = times.windows(2).map(|w| w[1] - w[0]).collect();
    intervals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let med_interval = intervals[intervals.len() / 2];
    if med_interval <= 0.0 {
        return None;
    }

    let mut indices: Vec<f64> = times.iter().enumerate().map(|(i, _)| i as f64).collect();
    let mut period = med_interval;
    let mut first = times[0];
    let mut weights = vec![1.0f64; times.len()];

    for _iteration in 0..4 {
        // Weighted least squares for (first, period).
        let (mut sw, mut sx, mut sy, mut sxx, mut sxy) = (0.0, 0.0, 0.0, 0.0, 0.0);
        for ((&k, &t), &w) in indices.iter().zip(times).zip(&weights) {
            sw += w;
            sx += w * k;
            sy += w * t;
            sxx += w * k * k;
            sxy += w * k * t;
        }
        let det = sw * sxx - sx * sx;
        if det.abs() < 1e-12 {
            return None;
        }
        first = (sy * sxx - sx * sxy) / det;
        period = (sw * sxy - sx * sy) / det;
        if period <= 0.0 {
            return None;
        }
        // Reassign indices to the nearest grid beat and down-weight outliers.
        let mut residuals: Vec<f64> = Vec::with_capacity(times.len());
        for (i, &t) in times.iter().enumerate() {
            let nearest = ((t - first) / period).round();
            indices[i] = nearest;
            residuals.push(t - (first + nearest * period));
        }
        let mut abs_res = residuals.iter().map(|r| r.abs()).collect::<Vec<_>>();
        abs_res.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let mad = abs_res[abs_res.len() / 2];
        let cutoff = (4.0 * mad).max(0.03).min(period * 0.45);
        for (i, &r) in residuals.iter().enumerate() {
            weights[i] = if r.abs() <= cutoff { 1.0 } else { 0.05 };
        }
    }

    let mut kept = 0usize;
    let mut sq_sum = 0.0f64;
    let mut w_sum = 0.0f64;
    for ((&k, &t), &w) in indices.iter().zip(times).zip(&weights) {
        if w > 0.5 {
            kept += 1;
            let r = t - (first + k * period);
            sq_sum += w * r * r;
            w_sum += w;
        }
    }
    if kept < 4 || w_sum <= 0.0 {
        return None;
    }
    let rms_sec = (sq_sum / w_sum).sqrt();

    // Canonicalise: time of the smallest beat index, shifted by whole periods
    // into `[0, period)` — the earliest grid beat that can occur in the audio.
    let min_index = indices.iter().copied().fold(f64::INFINITY, f64::min);
    let mut first_beat_sec = first + min_index * period;
    while first_beat_sec >= period {
        first_beat_sec -= period;
    }
    while first_beat_sec < 0.0 {
        first_beat_sec += period;
    }
    Some(GridFit {
        period_sec: period,
        first_beat_sec,
        rms_sec,
        kept_beats: kept,
    })
}

/// Refit phase only for a fixed (snapped) period; returns `(first_beat, rms)`.
fn refit_phase(times: &[f64], period_sec: f64, first_approx: f64) -> Option<(f64, f64)> {
    if times.is_empty() || period_sec <= 0.0 {
        return None;
    }
    let offsets: Vec<f64> = times
        .iter()
        .map(|t| {
            let k = ((t - first_approx) / period_sec).round();
            t - k * period_sec
        })
        .collect();
    // Median offset is robust against the few mis-tracked beats.
    let mut sorted = offsets.clone();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let phase = sorted[sorted.len() / 2];
    let (mut sq, mut n) = (0.0f64, 0usize);
    for &o in &offsets {
        let r = o - phase;
        if r.abs() <= 0.05 {
            sq += r * r;
            n += 1;
        }
    }
    if n == 0 {
        return None;
    }
    let rms = (sq / n as f64).sqrt();
    // Canonicalise the phase into `[0, period)`.
    let mut first_beat = phase;
    while first_beat >= period_sec {
        first_beat -= period_sec;
    }
    while first_beat < 0.0 {
        first_beat += period_sec;
    }
    Some((first_beat, rms))
}

/// Scores a fitted grid over the whole track: explained strong onsets +
/// mean onset at beats + prior.
fn score_grid(
    fit: &GridFit,
    onset: &[f32],
    peaks: &[(usize, f32)],
    sample_rate: u32,
    bpm: f64,
) -> f64 {
    let duration = onset.len() as f64 * HOP_SIZE as f64 / f64::from(sample_rate);
    score_grid_range(fit, onset, peaks, sample_rate, bpm, 0.0, duration)
}

/// [`score_grid`] restricted to `[start_sec, end_sec)` (used to verify
/// candidate tempo segments in S06b).
fn score_grid_range(
    fit: &GridFit,
    onset: &[f32],
    peaks: &[(usize, f32)],
    sample_rate: u32,
    bpm: f64,
    start_sec: f64,
    end_sec: f64,
) -> f64 {
    let period_frames = fit.period_sec * f64::from(sample_rate) / HOP_SIZE as f64;
    // Mean onset strength at grid beats inside the range.
    let mut beat_sum = 0.0f32;
    let mut beat_n = 0usize;
    let mut t = fit.first_beat_sec;
    while t < start_sec && fit.period_sec > 0.0 {
        t += fit.period_sec;
    }
    while t < end_sec {
        let frame = sec_to_frame(t, sample_rate);
        beat_sum += envelope_at(onset, frame);
        beat_n += 1;
        t += fit.period_sec;
        if beat_n > 100_000 {
            break;
        }
    }
    let beat_mean = if beat_n > 0 {
        f64::from(beat_sum / beat_n as f32)
    } else {
        0.0
    };
    // Fraction of strong-onset magnitude explained by a nearby grid beat.
    let tol_frames = (period_frames * 0.18).clamp(2.0, 8.0);
    let mut explained = 0.0f64;
    let mut total = 0.0f64;
    for &(frame, mag) in peaks {
        let time = frame_time_sec(frame as f64, sample_rate);
        if time < start_sec || time >= end_sec {
            continue;
        }
        total += f64::from(mag);
        let phase = (time - fit.first_beat_sec) / fit.period_sec;
        if (phase - phase.round()).abs() * period_frames <= tol_frames {
            explained += f64::from(mag);
        }
    }
    let coverage = if total > 0.0 { explained / total } else { 0.0 };
    let fit_quality = (-(fit.rms_sec / fit.period_sec.max(1e-9)) * 8.0).exp();
    0.45 * coverage + 0.35 * beat_mean.min(1.0) + 0.20 * fit_quality * tempo_prior(bpm)
}

#[derive(Debug, Clone, Copy)]
struct MeterChoice {
    beats_per_bar: u32,
    beat_unit: u32,
    /// Tact beats (quarter-note units) per bar.
    tact_per_bar: f64,
    bpm: f64,
    phase: usize,
    score: f64,
    margin: f64,
}

/// Score advantage a duple meter (2/4, 6/8) needs over 4/4 to be chosen (S06c).
const DUPLE_METER_MARGIN: f64 = 0.12;

/// Chooses meter and downbeat phase by scoring low-band evidence on downbeats.
///
/// Two complementary cues are combined: the low-band spectral flux (attack)
/// and the sustained low-band energy around the beat. Flux alone is fooled by
/// the broadband attack transient of high clicks; energy alone lags attacks.
/// Both are sampled as a maximum in a small window because flux peaks are
/// 1–2 frames wide and their centre wobbles with the window phase.
#[derive(Clone, Copy, PartialEq, Eq)]
enum PhaseMode {
    /// Compare periodicity across candidate meters without harmonic/drop bias.
    MeterPeriodicity,
    /// Rank phases within a chosen meter using harmonic novelty and breaks.
    HarmonicPhase,
    /// Same as `HarmonicPhase`, plus prefer a full-strength opening beat over
    /// a razor-thin mid-bar tie so song starts are not pushed into pre-roll.
    OpeningPhase,
}

/// Scores all `phases` bar-start candidates inside `[range_start, range_end)`
/// for a constant grid `(first_beat_sec, period_sec)`.
///
/// Combines low-band flux/energy, harmonic (chroma) boundary change, post-break
/// drop re-entries and—when `mode == PhaseMode::OpeningPhase`—a check that an
/// already full-strength opening beat is not discarded into pre-roll over a
/// razor-thin mid-bar tie. Returns `(phase, score)` for every phase and the
/// winning `(best_phase, best_score, margin)`.
#[allow(clippy::too_many_arguments)]
fn score_phases_in_range(
    features: &AnalysisFeatures,
    onset_low_norm: &[f32],
    low_energy_norm: &[f32],
    first_beat_sec: f64,
    period_sec: f64,
    phases: usize,
    range_start: f64,
    range_end: f64,
    mode: PhaseMode,
) -> (Vec<(usize, f64)>, usize, f64, f64) {
    let sample_rate = features.sample_rate;
    let duration = onset_low_norm.len() as f64 * HOP_SIZE as f64 / f64::from(sample_rate);
    let end = range_end.min(duration);
    let beat_flux = |sec: f64| -> f32 {
        let centre = sec_to_frame(sec, sample_rate);
        // Frame 0 always has zero flux (`prev_magnitudes = None`), so very
        // early attacks (< 120 ms) can only appear at frames 1..=2.
        let hi = if sec < 0.12 {
            ((centre + 2.0).ceil() as i32).max(2) - centre.floor() as i32
        } else {
            2
        };
        let lo = -2;
        (lo..=hi.min(5))
            .map(|d| envelope_at(onset_low_norm, centre + f64::from(d)))
            .fold(0.0f32, f32::max)
    };
    let beat_energy = |sec: f64| -> f32 {
        let centre = energy_sec_to_frame(sec, sample_rate);
        (-3..=3)
            .map(|d| envelope_at(low_energy_norm, centre + f64::from(d)))
            .fold(0.0f32, f32::max)
    };

    let mut beat_times: Vec<(usize, f64)> = Vec::new();
    let mut beat_index = 0usize;
    loop {
        let t = first_beat_sec + beat_index as f64 * period_sec;
        if t >= end {
            break;
        }
        if t >= range_start {
            beat_times.push((beat_index, t));
        }
        beat_index += 1;
        if beat_index > 100_000 {
            break;
        }
    }

    let rms_samples: Vec<f64> = beat_times
        .iter()
        .map(|&(_, t)| beat_rms_in(features, t, period_sec))
        .collect();
    let ref_p90_rms = percentile_f64(&rms_samples, 0.90).max(1e-6);

    let mut phase_scores: Vec<(usize, f64)> = Vec::with_capacity(phases);
    for phase in 0..phases {
        let (mut d_flux, mut d_energy, mut d_chroma, mut d_drop, mut d_n) =
            (0.0f64, 0.0f64, 0.0f64, 0.0f64, 0usize);
        let (mut o_flux, mut o_energy, mut o_chroma, mut o_drop, mut o_n) =
            (0.0f64, 0.0f64, 0.0f64, 0.0f64, 0usize);
        for (pos, &(b_idx, t)) in beat_times.iter().enumerate() {
            let flux = f64::from(beat_flux(t));
            let energy = f64::from(beat_energy(t));
            let chroma = chroma_change_at(features, t, period_sec);
            let cur_rms = rms_samples[pos];
            let drop = if t >= range_start + period_sec {
                let prev_rms = beat_rms_in(features, t - period_sec * 0.9, period_sec * 0.75);
                if prev_rms < 0.22 * ref_p90_rms
                    && cur_rms > 0.45 * ref_p90_rms
                    && cur_rms > prev_rms * 2.0
                {
                    1.0
                } else {
                    0.0
                }
            } else {
                0.0
            };
            if b_idx % phases == phase {
                d_flux += flux;
                d_energy += energy;
                d_chroma += chroma;
                d_drop += drop;
                d_n += 1;
            } else {
                o_flux += flux;
                o_energy += energy;
                o_chroma += chroma;
                o_drop += drop;
                o_n += 1;
            }
        }
        if d_n == 0 {
            phase_scores.push((phase, f64::NEG_INFINITY));
            continue;
        }
        let mean = |sum: f64, n: usize| if n > 0 { sum / n as f64 } else { 0.0 };
        let (down_flux, down_energy, down_chroma) =
            (mean(d_flux, d_n), mean(d_energy, d_n), mean(d_chroma, d_n));
        let (other_flux, other_energy, other_chroma) =
            (mean(o_flux, o_n), mean(o_energy, o_n), mean(o_chroma, o_n));
        let drop_bonus = if d_drop > o_drop {
            ((d_drop - o_drop) * 0.12).min(0.22)
        } else {
            0.0
        };
        let score = if mode != PhaseMode::MeterPeriodicity {
            0.45 * down_energy
                + 0.25 * (down_energy - other_energy)
                + 0.35 * down_flux
                + 0.20 * (down_flux - other_flux).max(-0.5)
                + 0.22 * (down_chroma - other_chroma).max(-0.3)
                + drop_bonus
        } else {
            0.45 * down_energy
                + 0.25 * (down_energy - other_energy)
                + 0.35 * down_flux
                + 0.20 * (down_flux - other_flux).max(-0.5)
        };
        phase_scores.push((phase, score));
    }

    let mut ranked = phase_scores.clone();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let (mut best_phase, best_score) = ranked.first().copied().unwrap_or((0, 0.0));
    let second_score = ranked.get(1).map_or(best_score, |&(_, s)| s);

    if mode == PhaseMode::OpeningPhase && !beat_times.is_empty() && phases > 1 {
        let local_open_p90 =
            percentile_f64(&rms_samples[..rms_samples.len().min(phases * 4)], 0.90);
        let open_thresh = (0.25 * ref_p90_rms).min(0.40 * local_open_p90).max(0.02);
        let open_pos = beat_times
            .iter()
            .take(phases * 2)
            .enumerate()
            .find(|&(i, _)| rms_samples[i] >= open_thresh)
            .map(|(i, _)| i);
        if let Some(op_idx) = open_pos {
            let (open_beat_idx, open_t) = beat_times[op_idx];
            let open_phase = open_beat_idx % phases;
            if open_phase != best_phase {
                let best_first = beat_times[op_idx..]
                    .iter()
                    .enumerate()
                    .find(|&(_, &(b, _))| b % phases == best_phase)
                    .map(|(rel, &(b, t))| (op_idx + rel, b, t));
                if let Some((best_pos, _, best_t)) = best_first {
                    let rms_open = rms_samples[op_idx];
                    let rms_best = rms_samples[best_pos].max(1e-6);
                    let low_open = f64::from(beat_energy(open_t));
                    let low_best = f64::from(beat_energy(best_t)).max(1e-6);
                    let open_score = phase_scores[open_phase].1;
                    let pre_silent = open_t < 0.14
                        || beat_rms_in(features, (open_t - period_sec * 0.65).max(0.0), 0.12)
                            < rms_open * 0.45;
                    let strong_opening =
                        rms_open >= rms_best * 0.65 && low_open >= low_best * 0.45 && pre_silent;
                    if strong_opening && best_score - open_score < 0.12 {
                        best_phase = open_phase;
                    }
                }
            }
        }
    }

    (
        phase_scores,
        best_phase,
        best_score,
        best_score - second_score,
    )
}

fn detect_meter(
    features: &AnalysisFeatures,
    onset_low_norm: &[f32],
    low_energy_norm: &[f32],
    fit: &GridFit,
) -> MeterChoice {
    let duration = onset_low_norm.len() as f64 * HOP_SIZE as f64 / f64::from(features.sample_rate);
    let mut candidates = Vec::new();
    // (beats_per_bar, beat_unit, tactus beats per bar, beat period, prior)
    let meters: [(u32, u32, f64, f64, f64); 4] = [
        (4, 4, 4.0, fit.period_sec, 0.02),
        (3, 4, 3.0, fit.period_sec, 0.0),
        (2, 4, 2.0, fit.period_sec, -0.01),
        (6, 8, 2.0, fit.period_sec / 3.0, -0.02),
    ];
    for (beats_per_bar, beat_unit, tact_per_bar, unit_period, prior) in meters {
        let phases = tact_per_bar as usize;
        // Meter selection scores periodicity (`is_opening = false`) without
        // penalising a meter when the track starts in a different-tempo intro;
        // opening alignment runs next on the chosen grid / segment 0.
        let (_, phase, raw_score, _) = score_phases_in_range(
            features,
            onset_low_norm,
            low_energy_norm,
            fit.first_beat_sec,
            fit.period_sec,
            phases,
            0.0,
            duration,
            PhaseMode::MeterPeriodicity,
        );
        if raw_score.is_finite() {
            candidates.push(MeterChoice {
                beats_per_bar,
                beat_unit,
                tact_per_bar,
                bpm: 60.0 / unit_period,
                phase,
                score: raw_score + prior,
                margin: 0.0,
            });
        }
    }
    candidates.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    // S06c: a duple bar (2/4, and 6/8 which scores like 2/4 on the tactus)
    // wins whenever the kick also lands on beat 3 — a standard rock/pop/rap
    // pattern. Musicians count such songs in 4/4 ("16 bars"), so 4/4 is kept
    // unless the duple meter is clearly stronger.
    if candidates
        .first()
        .is_some_and(|c| c.tact_per_bar == 2.0 && c.beats_per_bar != 4)
    {
        let duple_score = candidates[0].score;
        if let Some(pos) = candidates
            .iter()
            .position(|c| c.beats_per_bar == 4 && c.beat_unit == 4)
            && candidates[pos].score >= duple_score - DUPLE_METER_MARGIN
        {
            let four = candidates.remove(pos);
            candidates.insert(0, four);
        }
    }
    let mut best = candidates.first().copied().unwrap_or(MeterChoice {
        beats_per_bar: 4,
        beat_unit: 4,
        tact_per_bar: 4.0,
        bpm: 60.0 / fit.period_sec,
        phase: 0,
        score: 0.0,
        margin: 0.0,
    });
    if candidates.len() > 1 {
        best.margin = best.score - candidates[1].score;
    }
    best
}

/// Fits faster than this are checked against their half tempo (S06c).
const FAST_TACTUS_BPM: f64 = 160.0;

/// Decides whether the half tempo is the felt tactus (plan S06c).
///
/// `scored` holds `(bpm, score, first_beat_sec)` of all tracked hypotheses,
/// best first. Above [`FAST_TACTUS_BPM`] the grid score favours the double
/// tempo whenever eighth notes are as busy as the beats (strummed guitars,
/// hi-hats), although musicians count the slower pulse. Both hypotheses are
/// therefore weighted with the square root of the log-normal tempo prior; the
/// half tempo wins when it was tracked and scores higher after weighting.
/// The slow grid keeps every other fast beat — the parity the half-tempo fit
/// itself locked onto. Returns `(period_sec, first_beat_sec)` or `None`.
fn slower_tactus(
    scored: &[(f64, f64, f64)],
    period_sec: f64,
    first_beat_sec: f64,
) -> Option<(f64, f64)> {
    let &(best_bpm, best_score, _) = scored.first()?;
    if best_bpm <= FAST_TACTUS_BPM || period_sec <= 0.0 {
        return None;
    }
    let half = best_bpm / 2.0;
    let &(half_bpm, half_score, half_first) = scored
        .iter()
        .filter(|(bpm, _, _)| (bpm - half).abs() / half < 0.02)
        .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))?;
    let weighted = |bpm: f64, score: f64| score * tempo_prior(bpm).sqrt();
    if weighted(half_bpm, half_score) <= weighted(best_bpm, best_score) {
        return None;
    }
    let parity = ((half_first - first_beat_sec) / period_sec)
        .round()
        .rem_euclid(2.0);
    let slow_period = period_sec * 2.0;
    let mut first = first_beat_sec + parity * period_sec;
    while first >= slow_period {
        first -= slow_period;
    }
    Some((slow_period, first))
}

/// Fits a constant grid for `bpm_tactus` inside `[start_sec, end_sec]` by
/// DP beat tracking + robust fit (same snapping as the global fit).
fn fit_grid_in_range(
    onset: &[f32],
    fps: f64,
    sample_rate: u32,
    bpm_tactus: f64,
    start_sec: f64,
    end_sec: f64,
) -> Option<GridFit> {
    let first = (sec_to_frame(start_sec, sample_rate).ceil() as i64).clamp(0, onset.len() as i64);
    let last = (sec_to_frame(end_sec, sample_rate).floor() as i64).clamp(first, onset.len() as i64);
    let slice = onset.get(first as usize..last as usize)?;
    if slice.len() < 32 || bpm_tactus <= 0.0 {
        return None;
    }
    let period_frames = fps * 60.0 / bpm_tactus;
    let beat_frames = track_beats_dp(slice, period_frames, 100.0);
    if beat_frames.len() < 6 {
        return None;
    }
    let times: Vec<f64> = beat_frames
        .iter()
        .map(|&f| frame_time_sec(first as f64 + refined_frame(slice, f), sample_rate))
        .collect();
    let mut fit = fit_constant_grid(&times)?;
    // Snap the tactus tempo to a whole/half BPM when it costs almost nothing.
    let fitted_bpm = 60.0 / fit.period_sec;
    for snap in [fitted_bpm.round(), (fitted_bpm * 2.0).round() / 2.0] {
        if snap <= 0.0 || (snap - fitted_bpm).abs() < 1e-9 {
            continue;
        }
        let period = 60.0 / snap;
        if let Some((first_beat, rms)) = refit_phase(&times, period, fit.first_beat_sec) {
            let tolerance = (fit.rms_sec * 2.0).max(fit.rms_sec + 0.004);
            if rms <= tolerance {
                fit.period_sec = period;
                fit.first_beat_sec = first_beat;
                fit.rms_sec = rms;
                break;
            }
        }
    }
    Some(fit)
}

/// One candidate deviant-tempo region verified against the global grid.
#[derive(Debug, Clone)]
struct SegmentSpec {
    /// `[start, end]` seconds this segment's fit was verified on (its core).
    core_start: f64,
    core_end: f64,
    /// Estimated transition times (centres of the first/last deviant
    /// windows) used to place the segment boundary.
    hint_in: f64,
    hint_out: f64,
    fit: GridFit,
    /// Grid-unit BPM (counts `beat_unit` beats).
    bpm: f64,
}

/// Detects tempo segments (S06b): sliding 6 s window tempogram (1 s hop)
/// finds regions whose local tactus differs from the global fit by > ~4.5 %
/// for several windows; each candidate must then beat the global grid's
/// localised score inside its core by a clear margin. Returns the segment
/// list (first BPM = segment 0) plus the worst segment fit ratio.
fn detect_tempo_segments(
    onset: &[f32],
    onset_low_norm: &[f32],
    low_energy_norm: &[f32],
    peaks: &[(usize, f32)],
    features: &AnalysisFeatures,
    global_fit: &GridFit,
    meter: &MeterChoice,
) -> (Vec<crate::project::TempoSegment>, f64) {
    use crate::project::TempoSegment;
    let fps = f64::from(features.sample_rate) / features.hop_size as f64;
    let duration = onset.len() as f64 * HOP_SIZE as f64 / f64::from(features.sample_rate);
    let global_tactus_bpm = 60.0 / global_fit.period_sec.max(1e-9);
    // Grid-unit BPM per tactus BPM (6/8: 3 eighth units per dotted quarter).
    let units_per_tact = f64::from(meter.beats_per_bar) / meter.tact_per_bar.max(1e-9);
    if duration < 18.0 || global_tactus_bpm <= 0.0 {
        return (
            Vec::new(),
            global_fit.rms_sec / global_fit.period_sec.max(1e-9),
        );
    }

    // --- Local tempo trace -------------------------------------------------
    let win_frames = (6.0 * fps) as usize;
    let hop_frames = fps as usize;
    let mut locals: Vec<(f64, f64, f64)> = Vec::new(); // (t0, t1, tactus bpm)
    let mut scores: Vec<f64> = Vec::new();
    let mut start = 0usize;
    while start + win_frames <= onset.len() {
        let slice = &onset[start..start + win_frames];
        if let Some(&(bpm, score)) = tempogram(slice, fps).first() {
            // Snap octave equivalents to the global tactus frame so a
            // double-time window does not read as a tempo change. (×1.5/÷1.5
            // are *not* equivalents here: they would pull a genuinely
            // different tempo back towards the global one.)
            let mut best = bpm;
            let mut best_dist = f64::INFINITY;
            for mult in [1.0f64, 2.0, 0.5] {
                let cand = bpm * mult;
                let dist = (cand / global_tactus_bpm).ln().abs();
                if dist < best_dist {
                    best_dist = dist;
                    best = cand;
                }
            }
            let t0 = frame_time_sec(start as f64, features.sample_rate);
            let t1 = frame_time_sec((start + win_frames) as f64, features.sample_rate);
            locals.push((t0, t1, best));
            scores.push(score);
        }
        start += hop_frames;
    }
    if locals.len() < 4 {
        return (
            Vec::new(),
            global_fit.rms_sec / global_fit.period_sec.max(1e-9),
        );
    }
    // Median filter (width 3) against single-window outliers.
    let smoothed: Vec<f64> = locals
        .iter()
        .enumerate()
        .map(|(i, _)| {
            let lo = i.saturating_sub(1);
            let hi = (i + 2).min(locals.len());
            let mut window: Vec<f64> = locals[lo..hi].iter().map(|l| l.2).collect();
            window.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            window[window.len() / 2]
        })
        .collect();
    let deviant: Vec<bool> = smoothed
        .iter()
        .zip(&scores)
        .map(|(&bpm, &score)| (bpm / global_tactus_bpm).ln().abs() > 1.045f64.ln() && score >= 0.22)
        .collect();

    // --- Candidate runs (merge gaps of ≤ 2 windows) ------------------------
    let mut runs: Vec<(usize, usize)> = Vec::new(); // window index ranges
    let mut i = 0usize;
    while i < locals.len() {
        if !deviant[i] {
            i += 1;
            continue;
        }
        let mut j = i;
        let mut last_deviant = i;
        while j + 1 < locals.len() {
            j += 1;
            if deviant[j] {
                last_deviant = j;
            } else if j - last_deviant > 2 {
                break;
            }
        }
        runs.push((i, last_deviant));
        i = last_deviant + 1;
    }

    // --- Verify each run with a local grid fit -----------------------------
    let mut accepted: Vec<SegmentSpec> = Vec::new();
    for &(first_w, last_w) in &runs {
        if last_w + 1 - first_w < 2 {
            continue;
        }
        let core_start = (locals[first_w].0 + 1.0).max(0.0);
        let core_end = (locals[last_w].1 - 1.0).min(duration);
        if core_end - core_start < 3.0 {
            continue;
        }
        let mut window_bpms: Vec<f64> = smoothed[first_w..=last_w].to_vec();
        window_bpms.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let median_bpm = window_bpms[window_bpms.len() / 2];
        let Some(fit) = fit_grid_in_range(
            onset,
            fps,
            features.sample_rate,
            median_bpm,
            (core_start - 2.0).max(0.0),
            (core_end + 2.0).min(duration),
        ) else {
            continue;
        };
        if fit.rms_sec / fit.period_sec.max(1e-9) > 0.09 {
            continue;
        }
        let bpm_grid = (60.0 / fit.period_sec) * units_per_tact;
        let seg_score = score_grid_range(
            &fit,
            onset,
            peaks,
            features.sample_rate,
            bpm_grid,
            core_start,
            core_end,
        );
        let global_score = score_grid_range(
            global_fit,
            onset,
            peaks,
            features.sample_rate,
            global_tactus_bpm * units_per_tact,
            core_start,
            core_end,
        );
        if seg_score > global_score + 0.07 && seg_score > global_score * 1.12 {
            accepted.push(SegmentSpec {
                core_start,
                core_end,
                hint_in: (locals[first_w].0 + locals[first_w].1) / 2.0,
                hint_out: (locals[last_w].0 + locals[last_w].1) / 2.0,
                fit,
                bpm: bpm_grid,
            });
        }
    }
    if accepted.is_empty() {
        return (
            Vec::new(),
            global_fit.rms_sec / global_fit.period_sec.max(1e-9),
        );
    }

    // --- Assemble ordered specs (global grid fills the gaps) ---------------
    struct OrderedSpec {
        fit: GridFit,
        bpm: f64,
        /// Estimated transition time into this spec (boundary search centre).
        hint: f64,
    }
    let mut ordered: Vec<OrderedSpec> = Vec::new();
    let mut cursor = 0.0f64;
    let mut prev_hint_out = 0.0f64;
    for spec in &accepted {
        if spec.core_start > cursor + 3.0 {
            ordered.push(OrderedSpec {
                fit: global_fit.clone(),
                bpm: 60.0 / global_fit.period_sec * units_per_tact,
                hint: spec.hint_in,
            });
        }
        ordered.push(OrderedSpec {
            fit: spec.fit.clone(),
            bpm: spec.bpm,
            hint: if ordered.is_empty() {
                spec.hint_out
            } else {
                prev_hint_out.max(spec.hint_in.min(spec.core_start + 3.0))
            },
        });
        prev_hint_out = spec.hint_out;
        cursor = spec.core_end;
    }
    if cursor < duration - 3.0 || ordered.is_empty() {
        ordered.push(OrderedSpec {
            fit: global_fit.clone(),
            bpm: 60.0 / global_fit.period_sec * units_per_tact,
            hint: prev_hint_out,
        });
    }
    // If the first spec is a deviant one its core starts after 0; that is
    // fine (its fit covers the head backwards). If the first spec is the
    // global filler it likewise covers the head.

    // If an intro/preceding segment fades into a pause right after `hint`
    // before the following segment enters, advance the transition hint to the
    // musical re-entry so the bar boundary aligns with the drop instead of the
    // middle of the decay tail.
    for i in 0..ordered.len().saturating_sub(1) {
        let hint = ordered[i].hint;
        let search_end = (hint + 7.5).min(duration);
        if search_end <= hint + 1.0 {
            continue;
        }
        let next_ref_start = search_end;
        let next_ref_end = (next_ref_start + 8.0).min(duration);
        let next_rms_vals: Vec<f64> = {
            let lo = (energy_sec_to_frame(next_ref_start, features.sample_rate).floor() as isize)
                .clamp(0, features.rms.len() as isize - 1) as usize;
            let hi = (energy_sec_to_frame(next_ref_end, features.sample_rate).ceil() as isize)
                .clamp(lo as isize, features.rms.len() as isize - 1) as usize;
            features.rms[lo..=hi]
                .iter()
                .map(|&v| f64::from(v))
                .collect()
        };
        let next_ref = percentile_f64(&next_rms_vals, 0.85).max(1e-6);
        let step = 0.10f64;
        let win = 0.25f64;
        let mut quiet_start: Option<f64> = None;
        let mut drop_at: Option<f64> = None;
        let mut t = (hint - 0.5).max(0.0);
        while t + win <= search_end {
            let r = beat_rms_in(features, t, win);
            if r < 0.22 * next_ref {
                if quiet_start.is_none() {
                    quiet_start = Some(t);
                }
            } else if let Some(qs) = quiet_start {
                if t - qs >= 0.45 && r >= 0.45 * next_ref {
                    drop_at = Some(t);
                    break;
                }
                quiet_start = None;
            }
            t += step;
        }
        if let Some(drop_sec) = drop_at {
            let next_fit = &ordered[i + 1].fit;
            let next_cov = score_grid_range(
                next_fit,
                onset,
                peaks,
                features.sample_rate,
                ordered[i + 1].bpm,
                hint,
                drop_sec,
            );
            let prev_cov = score_grid_range(
                &ordered[i].fit,
                onset,
                peaks,
                features.sample_rate,
                ordered[i].bpm,
                hint,
                drop_sec,
            );
            if next_cov <= prev_cov + 0.08 {
                ordered[i].hint = drop_sec;
                ordered[i + 1].hint = drop_sec;
            }
        }
    }

    // --- Assign bars / start times -----------------------------------------
    let tact_per_bar = meter.tact_per_bar.max(1e-9);
    let global_bar = tact_per_bar * global_fit.period_sec;
    let global_downbeat = global_fit.first_beat_sec + meter.phase as f64 * global_fit.period_sec;
    let is_global = |fit: &GridFit| {
        (fit.period_sec - global_fit.period_sec).abs() < 1e-12
            && (fit.first_beat_sec - global_fit.first_beat_sec).abs() < 1e-12
    };
    let mut segments: Vec<TempoSegment> = Vec::new();
    let mut worst_ratio = 0.0f64;
    for (idx, spec) in ordered.iter().enumerate() {
        let fit = &spec.fit;
        worst_ratio = worst_ratio.max(fit.rms_sec / fit.period_sec.max(1e-9));
        let bar_dur = tact_per_bar * fit.period_sec;
        // First downbeat of this spec's grid.
        // For segment 0 with its own tempo (`!is_global`), score bar phases
        // directly on the segment's own audio (`[0, end)`) instead of copying
        // `global_downbeat` across a transition/gap (which would shift bar 1
        // onto a mid-bar beat). Subsequent deviant segments take their phase
        // from the global bar lines at the transition.
        let mut downbeat = if is_global(fit) {
            global_downbeat
        } else if idx == 0 {
            let seg0_end = ordered.get(1).map_or(duration, |n| n.hint);
            let phases = tact_per_bar.round().max(1.0) as usize;
            let (scores, best_phase, best_score, _) = score_phases_in_range(
                features,
                onset_low_norm,
                low_energy_norm,
                fit.first_beat_sec,
                fit.period_sec,
                phases,
                0.0,
                seg0_end,
                PhaseMode::OpeningPhase,
            );
            if best_score.is_finite() {
                let mut cand_phase = best_phase;
                // Only defer to continuity when the intro's own bar cues are
                // virtually tied and there is another phrase right after.
                if let Some(next) = ordered.get(1)
                    && (scores.iter().map(|s| s.1).fold(f64::INFINITY, f64::min) - best_score).abs()
                        < 0.015
                {
                    let boundary = if is_global(&next.fit) {
                        next.hint
                    } else {
                        spec.hint
                    };
                    let base_global = ((boundary - global_downbeat) / global_bar).round();
                    let g = global_downbeat + base_global * global_bar;
                    let k = ((g - fit.first_beat_sec) / fit.period_sec).round() as i64;
                    let gp = k.rem_euclid(phases as i64) as usize;
                    if let Some((_, gs)) = scores.iter().find(|&&(p, _)| p == gp)
                        && best_score - gs < 0.015
                    {
                        cand_phase = gp;
                    }
                }
                fit.first_beat_sec + cand_phase as f64 * fit.period_sec
            } else {
                fit.first_beat_sec
            }
        } else {
            let boundary = ordered
                .get(idx + 1)
                .filter(|next| is_global(&next.fit))
                .map_or(spec.hint, |next| next.hint);
            let base_global = ((boundary - global_downbeat) / global_bar).round();
            let base_beat = ((boundary - fit.first_beat_sec) / fit.period_sec).round();
            let span = (2.0 * tact_per_bar).ceil() as i64;
            let mut best: Option<(f64, f64)> = None; // (cost, beat time)
            for m in -2i64..=2 {
                let g = global_downbeat + (base_global + m as f64) * global_bar;
                for k in -span..=span {
                    let b = fit.first_beat_sec + (base_beat + k as f64) * fit.period_sec;
                    let cost = (b - g).abs() + 0.1 * (g - boundary).abs();
                    if best.is_none_or(|(c, _)| cost < c) {
                        best = Some((cost, b));
                    }
                }
            }
            best.map_or(
                fit.first_beat_sec + meter.phase as f64 * fit.period_sec,
                |(_, b)| b,
            )
        };
        while downbeat - bar_dur >= 0.0 {
            downbeat -= bar_dur;
        }
        while downbeat < 0.0 {
            downbeat += bar_dur;
        }
        if idx == 0 {
            segments.push(TempoSegment {
                start_bar: 0,
                bpm: spec.bpm,
                start_sec: downbeat,
            });
            continue;
        }
        // Boundary: the downbeat pair (prev segment × this segment) closest
        // to the estimated transition time. At a real tempo change both
        // grids share the boundary bar line, so the closest pair coincides.
        let hint = spec.hint;
        let Some(prev) = segments.last().cloned() else {
            continue;
        };
        let prev_bar_dur = tact_per_bar * 60.0 / (prev.bpm / units_per_tact).max(1e-9);
        let base_prev = ((hint - prev.start_sec) / prev_bar_dur).round();
        let base_new = ((hint - downbeat) / bar_dur).round();
        let mut best_pair: Option<(f64, f64, f64, f64)> = None; // (cost, diff, prev_t, new_t)
        for dp in -2i64..=2 {
            let prev_bars = base_prev + dp as f64;
            if prev_bars < 1.0 {
                continue;
            }
            let prev_t = prev.start_sec + prev_bars * prev_bar_dur;
            for dn in -2i64..=2 {
                let new_t = downbeat + (base_new + dn as f64) * bar_dur;
                if new_t <= prev.start_sec {
                    continue;
                }
                let diff = (prev_t - new_t).abs();
                let mid_dist = (0.5 * (prev_t + new_t) - hint).abs();
                let cost = diff + 0.15 * mid_dist;
                if best_pair.is_none_or(|(c, _, _, _)| cost < c) {
                    best_pair = Some((cost, diff, prev_t, new_t));
                }
            }
        }
        let (_, diff, prev_t, new_t) = best_pair.unwrap_or((0.0, 0.0, hint, hint));
        let continuity = diff <= 0.30 * prev_bar_dur.min(bar_dur);
        let (start_sec, start_bar) = if continuity {
            let bars = ((prev_t - prev.start_sec) / prev_bar_dur).round().max(1.0);
            (prev_t, prev.start_bar + bars as u32)
        } else {
            let bars = (((new_t - prev.start_sec) / prev_bar_dur).floor() as i64).max(1);
            (new_t, prev.start_bar + bars as u32)
        };
        segments.push(TempoSegment {
            start_bar,
            bpm: spec.bpm,
            start_sec,
        });
    }

    // Drop segments spanning < 2 bars (except a lone segment), and merge
    // near-equal neighbours; renumber start bars after drops.
    let total_bars_est = segments.last().map_or(0, |s| {
        s.start_bar
            + (((duration - s.start_sec) / (tact_per_bar * 60.0 / (s.bpm / units_per_tact))).ceil()
                as u32)
    });
    let mut kept: Vec<TempoSegment> = Vec::new();
    for (i, seg) in segments.iter().enumerate() {
        let end_bar = if i + 1 < segments.len() {
            segments[i + 1].start_bar
        } else {
            total_bars_est
        };
        let span = end_bar.saturating_sub(seg.start_bar);
        if segments.len() > 1 && span < 2 {
            continue;
        }
        if let Some(prev) = kept.last()
            && (prev.bpm / seg.bpm).ln().abs() < 1.02f64.ln()
        {
            continue;
        }
        kept.push(seg.clone());
    }
    if kept.is_empty() {
        kept = segments;
    }
    // Renumber: dropped segments are absorbed by their predecessor, so the
    // kept start bars stay valid times-wise; ensure strict monotonicity.
    // A dropped head segment is absorbed by extrapolating the new first
    // segment backwards over its bars.
    let head_shift = kept.first().map_or(0, |s| s.start_bar);
    if head_shift > 0 {
        let dur0 = tact_per_bar * 60.0 / (kept[0].bpm / units_per_tact).max(1e-9);
        kept[0].start_sec -= f64::from(head_shift) * dur0;
        if dur0 > 0.0 {
            if (-0.045..0.0).contains(&kept[0].start_sec) {
                kept[0].start_sec = 0.0;
            } else {
                while kept[0].start_sec < 0.0 {
                    kept[0].start_sec += dur0;
                }
                while kept[0].start_sec - dur0 >= 0.0 {
                    kept[0].start_sec -= dur0;
                }
            }
        }
        for seg in &mut kept {
            seg.start_bar -= head_shift;
        }
    }
    let mut bar_cursor = 0u32;
    for seg in &mut kept {
        seg.start_bar = seg.start_bar.max(bar_cursor + u32::from(bar_cursor > 0));
        bar_cursor = seg.start_bar;
    }
    kept.truncate(6);
    (kept, worst_ratio)
}

/// Refines the downbeat phase against time-domain attacks.
///
/// The STFT flux peak localises a beat only to about a hop (11.6 ms) plus a
/// window-phase wobble. Here the RMS envelope (192-sample windows, 64-sample
/// hop) of the raw buffer is aligned to the fitted beats: the shift that
/// maximises the summed envelope rise at beat positions (parabolically
/// interpolated) is applied to the first downbeat. `REFINE_CAL_SEC` absorbs
/// the constant bias of the RMS-rise definition (measured on synthetic
/// clicks; the regression tests pin the result to ±15 ms).
const REFINE_CAL_SEC: f64 = 0.004;

/// Best RMS-rise shift (seconds, `|shift| ≤ ~40 ms`) for beats starting at
/// `first_beat_sec` stepping `unit_sec`, scored only inside
/// `[range_start, range_end]`. `None` when no clear attack alignment exists.
fn refined_shift_sec(
    samples: &[f32],
    sample_rate: u32,
    unit_sec: f64,
    first_beat_sec: f64,
    range_start: f64,
    range_end: f64,
) -> Option<f64> {
    let sr = f64::from(sample_rate);
    if unit_sec <= 0.0 || samples.is_empty() || sample_rate == 0 {
        return None;
    }
    const WIN: usize = 192;
    const HOP: usize = 64;
    let blocks = samples.len() / HOP;
    if blocks < 4 {
        return None;
    }
    // RMS envelope per block (window starts at block*hop).
    let mut env = vec![0.0f32; blocks];
    for (b, slot) in env.iter_mut().enumerate() {
        let start = b * HOP;
        let end = (start + WIN).min(samples.len());
        let mut sum = 0.0f64;
        for &s in &samples[start..end] {
            sum += f64::from(s) * f64::from(s);
        }
        *slot = (sum / (end - start).max(1) as f64).sqrt() as f32;
    }
    let mut rise = vec![0.0f32; blocks];
    for b in 1..blocks {
        rise[b] = (env[b] - env[b - 1]).max(0.0);
    }

    let duration = (samples.len() as f64 / sr).min(range_end);
    let mut beat_blocks: Vec<i64> = Vec::new();
    let mut t = first_beat_sec;
    if t < range_start && unit_sec > 0.0 {
        t += ((range_start - t) / unit_sec).ceil() * unit_sec;
    }
    while t < duration - 0.05 {
        beat_blocks.push((t * sr / HOP as f64).round() as i64);
        t += unit_sec;
    }
    if beat_blocks.len() < 4 {
        return None;
    }
    let score_at = |shift_blocks: i64| -> f64 {
        beat_blocks
            .iter()
            .map(|&b| {
                let idx = b + shift_blocks;
                if idx >= 0 && (idx as usize) < blocks {
                    f64::from(rise[idx as usize])
                } else {
                    0.0
                }
            })
            .sum()
    };
    let range = 12i64; // ±12 blocks ≈ ±35 ms
    let mut best_shift = 0i64;
    let mut best_score = f64::NEG_INFINITY;
    for shift in -range..=range {
        let s = score_at(shift);
        if s > best_score {
            best_score = s;
            best_shift = shift;
        }
    }
    if best_score <= 0.0 {
        return None;
    }
    // Parabolic interpolation of the peak.
    let (s_prev, s_next) = (score_at(best_shift - 1), score_at(best_shift + 1));
    let denom = s_prev - 2.0 * best_score + s_next;
    let frac = if denom.abs() > 1e-12 {
        (0.5 * (s_prev - s_next) / denom).clamp(-1.0, 1.0)
    } else {
        0.0
    };
    let shift_sec = (best_shift as f64 + frac) * HOP as f64 / sr + REFINE_CAL_SEC;
    if shift_sec.abs() > 0.04 {
        return None;
    }
    Some(shift_sec)
}

fn refine_downbeat_phase(samples: &[f32], sample_rate: u32, analysis: &mut GridAnalysis) {
    // `bpm` counts beat units (plan §2.3), so the unit period is just 60/bpm.
    let unit_sec = 60.0 / analysis.bpm;
    let duration = samples.len() as f64 / f64::from(sample_rate.max(1));
    let Some(shift_sec) = refined_shift_sec(
        samples,
        sample_rate,
        unit_sec,
        analysis.first_downbeat_sec,
        analysis.first_downbeat_sec,
        duration,
    ) else {
        return;
    };
    let bar_sec = unit_sec * analysis.beats_per_bar as f64;
    let mut first = analysis.first_downbeat_sec + shift_sec;
    if bar_sec > 0.0 {
        if analysis.first_downbeat_sec < 0.1 * bar_sec && (-0.045..0.0).contains(&first) {
            first = 0.0;
        } else {
            while first < 0.0 {
                first += bar_sec;
            }
            while first - bar_sec >= 0.0 {
                first -= bar_sec;
            }
        }
    }
    analysis.first_downbeat_sec = first;
}

/// Analyses a 22 050 Hz mono buffer and returns the constant grid.
///
/// `on_progress` receives stage updates; `cancel` aborts cooperatively.
pub fn analyze_grid(
    samples: &[f32],
    sample_rate: u32,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<GridAnalysis> {
    let features = extract_features(samples, sample_rate, cancel, on_progress)?;
    let mut analysis = analyze_features(&features, cancel, on_progress)?;
    refine_grid_phases(samples, sample_rate, &mut analysis);
    Ok(analysis)
}

/// Time-domain phase refinement of a fitted grid (S05/S06b): aligns the
/// first downbeat (or each tempo segment's start) to RMS attacks within
/// ±40 ms. Shared by the DSP and the ML analysis (S14).
pub(crate) fn refine_grid_phases(samples: &[f32], sample_rate: u32, analysis: &mut GridAnalysis) {
    if analysis.tempo_segments.len() > 1 {
        // S06b: refine each segment's phase inside its own time range.
        let duration = samples.len() as f64 / f64::from(sample_rate.max(1));
        let segments = analysis.tempo_segments.clone();
        for (i, seg) in segments.iter().enumerate() {
            let end = segments.get(i + 1).map_or(duration, |n| n.start_sec);
            let unit_sec = 60.0 / seg.bpm.max(1e-9);
            if let Some(shift) = refined_shift_sec(
                samples,
                sample_rate,
                unit_sec,
                seg.start_sec,
                seg.start_sec,
                end,
            ) {
                // Keep the refined value on the same bar as fitted (clamp `-45 ms..0`
                // on segment 0 to `0.0` so a downbeat at sample 0 never wraps by a bar).
                let bar_sec = unit_sec * analysis.beats_per_bar as f64;
                let mut refined = seg.start_sec + shift;
                if bar_sec > 0.0 {
                    let k = ((seg.start_sec - refined) / bar_sec).round();
                    refined += k * bar_sec;
                    if i == 0 && (-0.045..0.0).contains(&refined) {
                        refined = 0.0;
                    } else if i == 0 {
                        while refined < 0.0 {
                            refined += bar_sec;
                        }
                        while refined - bar_sec >= 0.0 {
                            refined -= bar_sec;
                        }
                    }
                }
                analysis.tempo_segments[i].start_sec = refined;
            }
        }
        analysis.first_downbeat_sec = analysis.tempo_segments[0].start_sec;
    } else {
        refine_downbeat_phase(samples, sample_rate, analysis);
    }
}

/// Analyses pre-extracted features (shared entry for S05/S06 callers).
pub fn analyze_features(
    features: &AnalysisFeatures,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<GridAnalysis> {
    let fps = f64::from(features.sample_rate) / features.hop_size as f64;
    let onset = normalise_envelope(&features.onset_total);
    let onset_low = normalise_envelope(&features.onset_low);
    if features.frame_count < 16 {
        return Err(Error::CorruptFile("audio is too short to analyse".into()));
    }
    if onset.iter().all(|v| *v <= 0.01) {
        // Playable but silent: the file is not damaged, there is simply no
        // beat to find – say so with its own code (S16 edge audit).
        return Err(Error::SilentAudio(
            "audio has no detectable onsets (silence)".into(),
        ));
    }

    on_progress(AnalysisProgress {
        stage: AnalysisStage::EstimatingTempo,
        percent: 35,
    });
    check_cancelled(cancel)?;
    let tempo_scores = tempogram(&onset, fps);
    if tempo_scores.is_empty() {
        return Err(Error::CorruptFile("no tempo could be estimated".into()));
    }
    let max_score = tempo_scores
        .first()
        .map(|(_, s)| *s)
        .unwrap_or(0.0)
        .max(1e-9);

    // Candidate generation: top tempogram peaks plus ×2 / ÷2 / ×⅔ / ×1.5 variants.
    let mut candidate_bpms: Vec<f64> = Vec::new();
    let push_candidate = |bpm: f64, list: &mut Vec<f64>| {
        if (40.0..=260.0).contains(&bpm) && !list.iter().any(|c| (c - bpm).abs() / bpm < 0.03) {
            list.push(bpm);
        }
    };
    for &(bpm, score) in tempo_scores.iter().take(12) {
        if score < max_score * 0.35 || candidate_bpms.len() >= 4 {
            break;
        }
        push_candidate(bpm, &mut candidate_bpms);
    }
    if candidate_bpms.is_empty() {
        push_candidate(tempo_scores[0].0, &mut candidate_bpms);
    }
    let seeds = candidate_bpms.clone();
    for seed in seeds {
        for variant in [seed * 2.0, seed / 2.0, seed * 2.0 / 3.0, seed * 1.5] {
            push_candidate(variant, &mut candidate_bpms);
        }
    }
    candidate_bpms.truncate(8);

    on_progress(AnalysisProgress {
        stage: AnalysisStage::TrackingBeats,
        percent: 55,
    });
    let peaks = onset_peaks(&onset, 0.25);
    struct ScoredFit {
        bpm: f64,
        fit: GridFit,
        score: f64,
    }
    let mut scored: Vec<ScoredFit> = Vec::new();
    for &bpm in &candidate_bpms {
        check_cancelled(cancel)?;
        let period_frames = fps * 60.0 / bpm;
        let beat_frames = track_beats_dp(&onset, period_frames, 100.0);
        if beat_frames.len() < 4 {
            continue;
        }
        let times: Vec<f64> = beat_frames
            .iter()
            .map(|&f| frame_time_sec(refined_frame(&onset, f), features.sample_rate))
            .collect();
        let Some(fit) = fit_constant_grid(&times) else {
            continue;
        };
        let fitted_bpm = 60.0 / fit.period_sec;
        if !(40.0..=260.0).contains(&fitted_bpm) {
            continue;
        }
        let score = score_grid(&fit, &onset, &peaks, features.sample_rate, fitted_bpm);
        scored.push(ScoredFit {
            bpm: fitted_bpm,
            fit,
            score,
        });
    }
    if scored.is_empty() {
        return Err(Error::CorruptFile(
            "no consistent beat grid could be tracked".into(),
        ));
    }
    scored.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    on_progress(AnalysisProgress {
        stage: AnalysisStage::FittingGrid,
        percent: 80,
    });
    check_cancelled(cancel)?;

    // Take the best fit, then snap BPM to a whole/half value when it costs
    // almost nothing in residual error (musical tempos are usually round).
    let best = &scored[0];
    let beat_frames = track_beats_dp(&onset, fps * 60.0 / best.bpm, 100.0);
    let times: Vec<f64> = beat_frames
        .iter()
        .map(|&f| frame_time_sec(refined_frame(&onset, f), features.sample_rate))
        .collect();
    let mut final_bpm = best.bpm;
    let mut final_first_beat = best.fit.first_beat_sec;
    let mut final_rms = best.fit.rms_sec;
    for snap in [best.bpm.round(), (best.bpm * 2.0).round() / 2.0] {
        if snap <= 0.0 || (snap - best.bpm).abs() < 1e-9 {
            continue;
        }
        let period = 60.0 / snap;
        if let Some((first_beat, rms)) = refit_phase(&times, period, best.fit.first_beat_sec) {
            let tolerance = (best.fit.rms_sec * 2.0).max(best.fit.rms_sec + 0.004);
            if rms <= tolerance {
                final_bpm = snap;
                final_first_beat = first_beat;
                final_rms = rms;
                break;
            }
        }
    }
    // S06c: dense eighth-note pulses (strummed guitars, hi-hats) let the
    // double tempo explain more onsets than the tactus musicians count.
    if let Some((period, first_beat)) = slower_tactus(
        &scored
            .iter()
            .map(|s| (s.bpm, s.score, s.fit.first_beat_sec))
            .collect::<Vec<_>>(),
        60.0 / final_bpm,
        final_first_beat,
    ) {
        final_bpm = 60.0 / period;
        final_first_beat = first_beat;
    }
    let final_period = 60.0 / final_bpm;
    // If IRLS placed beat 0 just inside `[period - 45 ms, period)` because the
    // track starts right at sample 0 (before `FLUX_PEAK_OFFSET`), snap beat 0
    // to `0.0` when `frame 0` already carries beat-level RMS rather than silence.
    if final_period - final_first_beat <= 0.045
        && let Some(&r0) = features.rms.first()
    {
        let r_next = beat_rms_in(features, final_first_beat, final_period);
        if f64::from(r0) >= 0.55 * r_next && r_next > 0.0 {
            final_first_beat = 0.0;
        }
    }

    on_progress(AnalysisProgress {
        stage: AnalysisStage::DetectingMeter,
        percent: 92,
    });
    check_cancelled(cancel)?;
    let fit = GridFit {
        period_sec: final_period,
        first_beat_sec: final_first_beat,
        rms_sec: final_rms,
        kept_beats: best.fit.kept_beats,
    };
    let low_energy = normalise_envelope(&features.low_energy);
    let mut meter = detect_meter(features, &onset_low, &low_energy, &fit);
    // Refine phase of the chosen meter using harmonic change + drop + opening-beat cues
    // so constant-tempo intros do not clip opening beats into pre-roll.
    let duration = features.duration_sec();
    let phases = meter.tact_per_bar.round().max(1.0) as usize;
    let (_, opening_phase, raw_phase_score, _) = score_phases_in_range(
        features,
        &onset_low,
        &low_energy,
        final_first_beat,
        final_period,
        phases,
        0.0,
        duration,
        PhaseMode::OpeningPhase,
    );
    if raw_phase_score.is_finite() {
        meter.phase = opening_phase;
    }
    let bar_sec = meter.tact_per_bar * final_period;
    // The phase beat is the first downbeat at/after the first tracked beat;
    // shifting back whole bars would only move it before the audio starts
    // whenever the first tracked beat is itself a downbeat.
    let mut first_downbeat = final_first_beat + meter.phase as f64 * final_period;
    // Earliest downbeat inside the audio: shift back whole bars while the
    // result stays >= 0, forward while negative.
    while first_downbeat - bar_sec >= 0.0 {
        first_downbeat -= bar_sec;
    }
    while first_downbeat < 0.0 {
        first_downbeat += bar_sec;
    }

    // Refine global downbeat phase (used by non-opening tempo segments) without
    // forcing `first_active_beat` parity onto later main segments after an intro.
    let (_, main_phase, main_score, _) = score_phases_in_range(
        features,
        &onset_low,
        &low_energy,
        final_first_beat,
        final_period,
        phases,
        0.0,
        duration,
        PhaseMode::HarmonicPhase,
    );
    let _ = main_score;
    let mut meter_for_segments = meter;
    meter_for_segments.phase = main_phase;

    // S06b: variable-tempo segments (e.g. a faster intro over a steady main
    // tempo). Detection is verified against the global grid per region; on
    // truly constant tracks it returns no segments.
    check_cancelled(cancel)?;
    let (tempo_segments, worst_ratio) = detect_tempo_segments(
        &onset,
        &onset_low,
        &low_energy,
        &peaks,
        features,
        &fit,
        &meter_for_segments,
    );
    let segmented = !tempo_segments.is_empty();
    let (grid_bpm, grid_first_downbeat) = if segmented {
        (tempo_segments[0].bpm, tempo_segments[0].start_sec)
    } else {
        (meter.bpm, first_downbeat)
    };

    // Confidence: grid score, fit quality and meter margin.
    let segmented_quality = (-(worst_ratio) * 10.0).exp().clamp(0.0, 1.0);
    let fit_quality = if segmented {
        segmented_quality
    } else {
        (-(final_rms / final_period) * 10.0).exp().clamp(0.0, 1.0)
    };
    let meter_quality = (0.45 + meter.margin * 2.0).clamp(0.0, 1.0);
    let confidence =
        (0.45 * best.score.clamp(0.0, 1.0) + 0.35 * fit_quality + 0.20 * meter_quality)
            .clamp(0.0, 1.0);
    let stability_ratio = if segmented {
        worst_ratio
    } else {
        final_rms / final_period
    };
    let tempo_stability = (1.0 - stability_ratio.clamp(0.0, 1.0)).clamp(0.0, 1.0);

    // Deduplicate hypotheses that converged to (nearly) the same tempo from
    // different seeds.
    let mut bpm_candidates: Vec<BpmCandidate> = Vec::new();
    for s in &scored {
        if bpm_candidates
            .iter()
            .any(|c: &BpmCandidate| (c.bpm - s.bpm).abs() / s.bpm.max(1.0) < 0.01)
        {
            continue;
        }
        bpm_candidates.push(BpmCandidate {
            bpm: s.bpm,
            score: s.score,
        });
        if bpm_candidates.len() >= 5 {
            break;
        }
    }
    // The chosen tempo leads the list when it is not already first; a tracked
    // hypothesis of (nearly) the same tempo is moved up instead of repeated.
    if bpm_candidates
        .first()
        .is_none_or(|c| (c.bpm - final_bpm).abs() > 0.3)
    {
        let leader = match bpm_candidates
            .iter()
            .position(|c| (c.bpm - final_bpm).abs() / final_bpm.max(1.0) < 0.01)
        {
            Some(pos) => BpmCandidate {
                bpm: final_bpm,
                score: bpm_candidates.remove(pos).score,
            },
            None => BpmCandidate {
                bpm: final_bpm,
                score: best.score,
            },
        };
        bpm_candidates.insert(0, leader);
        bpm_candidates.truncate(5);
    }

    on_progress(AnalysisProgress {
        stage: AnalysisStage::DetectingMeter,
        percent: 100,
    });

    Ok(GridAnalysis {
        bpm: grid_bpm,
        beats_per_bar: meter.beats_per_bar,
        beat_unit: meter.beat_unit,
        first_downbeat_sec: grid_first_downbeat,
        confidence,
        bpm_candidates,
        tempo_stability,
        tempo_segments,
        method: AnalysisMethod::Dsp,
    })
}

/// Formats a meter as `"<beats>/<unit>"` (e.g. `"4/4"`, `"6/8"`).
pub fn format_meter_label(beats_per_bar: u32, beat_unit: u32) -> String {
    format!("{beats_per_bar}/{beat_unit}")
}

/// Cache file name for an audio hash (`<hash>-v<algo>.json`, colon-safe).
pub fn analysis_cache_file_name(hash: &str) -> String {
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
    format!("{stem}-v{ANALYSIS_ALGO_VERSION}.json")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;

    const SR: u32 = 22_050;

    /// Deterministic PRNG (mulberry32) for synthetic signals.
    fn rng(seed: u32) -> impl FnMut() -> f32 {
        let mut state = seed;
        move || {
            state = state.wrapping_add(0x6D2B_79F5);
            let mut z = state;
            z = (z ^ (z >> 15)).wrapping_mul(z | 1);
            z ^= z >> 7;
            z = z.wrapping_mul(z | 61);
            ((z ^ (z >> 14)) as f32 / u32::MAX as f32) * 2.0 - 1.0
        }
    }

    /// Builds a click track: `bpm` with first beat at `offset`, `beats_per_bar`
    /// for accent patterns (downbeats loud + low), optional swing eighths and
    /// pink-ish noise (simple one-pole low-passed white noise).
    fn click_track(
        bpm: f64,
        offset: f64,
        beats_per_bar: usize,
        duration_sec: f64,
        swing: bool,
        noise_level: f32,
        seed: u32,
    ) -> Vec<f32> {
        let n = (duration_sec * SR as f64) as usize;
        let mut samples = vec![0.0f32; n];
        let mut noise = rng(seed);
        let mut lp = 0.0f32;
        for s in samples.iter_mut() {
            let white = noise();
            lp += 0.12 * (white - lp);
            *s += lp * noise_level * 2.5 + white * noise_level * 0.35;
        }
        let beat_sec = 60.0 / bpm;
        let click = |samples: &mut Vec<f32>, at_sec: f64, freq: f64, amp: f32| {
            let start = (at_sec * SR as f64).round() as usize;
            let len = (0.09 * SR as f64) as usize;
            for i in 0..len {
                if start + i >= samples.len() {
                    break;
                }
                let t = i as f64 / SR as f64;
                let env = (-t * 55.0).exp();
                samples[start + i] +=
                    (2.0 * std::f64::consts::PI * freq * t).sin() as f32 * env as f32 * amp;
            }
        };
        let mut beat = 0usize;
        loop {
            let t = offset + beat as f64 * beat_sec;
            if t >= duration_sec {
                break;
            }
            let downbeat = beat.is_multiple_of(beats_per_bar);
            if downbeat {
                click(&mut samples, t, 110.0, 0.95);
            } else {
                click(&mut samples, t, 880.0, 0.55);
            }
            if swing && t + beat_sec * 0.66 < duration_sec {
                click(&mut samples, t + beat_sec * 0.66, 1_600.0, 0.3);
            }
            beat += 1;
        }
        samples
    }

    /// Two-tempo click track (S06b): `intro_bars` bars at `intro_bpm`, then
    /// `main_bars` bars at `main_bpm`, starting at `offset` (4/4 accents).
    fn two_tempo_track(
        intro_bpm: f64,
        intro_bars: usize,
        main_bpm: f64,
        main_bars: usize,
        offset: f64,
    ) -> Vec<f32> {
        let total_sec = offset
            + intro_bars as f64 * 4.0 * 60.0 / intro_bpm
            + main_bars as f64 * 4.0 * 60.0 / main_bpm
            + 2.0;
        let mut samples = vec![0.0f32; (total_sec * SR as f64) as usize];
        let click = |samples: &mut Vec<f32>, at_sec: f64, freq: f64, amp: f32| {
            let start = (at_sec * SR as f64).round() as usize;
            let len = (0.09 * SR as f64) as usize;
            for i in 0..len {
                if start + i >= samples.len() {
                    break;
                }
                let t = i as f64 / SR as f64;
                let env = (-t * 55.0).exp();
                samples[start + i] +=
                    (2.0 * std::f64::consts::PI * freq * t).sin() as f32 * env as f32 * amp;
            }
        };
        let mut t = offset;
        let mut beat_in_bar = 0usize;
        for (bpm, bars) in [(intro_bpm, intro_bars), (main_bpm, main_bars)] {
            let beat_sec = 60.0 / bpm;
            for _ in 0..bars * 4 {
                if beat_in_bar == 0 {
                    click(&mut samples, t, 110.0, 0.95);
                } else {
                    click(&mut samples, t, 880.0, 0.55);
                }
                beat_in_bar = (beat_in_bar + 1) % 4;
                t += beat_sec;
            }
        }
        samples
    }

    fn analyse(samples: &[f32]) -> GridAnalysis {
        let cancel = AtomicBool::new(false);
        analyze_grid(samples, SR, &cancel, &mut |_| {}).unwrap()
    }

    #[test]
    fn flux_peak_time_matches_calibrated_offset() {
        // Regression test for `FLUX_PEAK_OFFSET`: the flux peak of an isolated
        // click must map back to the click time within one hop (±12 ms).
        for click_t in [1.0f64, 1.013, 0.517] {
            let mut samples = vec![0.0f32; (3.0 * SR as f64) as usize];
            let start = (click_t * SR as f64).round() as usize;
            for i in 0..(0.09 * SR as f64) as usize {
                let t = i as f64 / SR as f64;
                samples[start + i] += (2.0 * std::f64::consts::PI * 110.0 * t).sin() as f32
                    * (-t * 55.0).exp() as f32;
            }
            let cancel = AtomicBool::new(false);
            let f = extract_features(&samples, SR, &cancel, &mut |_| {}).unwrap();
            let (idx, _) = f
                .onset_total
                .iter()
                .enumerate()
                .max_by(|a, b| a.1.partial_cmp(b.1).unwrap_or(std::cmp::Ordering::Equal))
                .unwrap();
            let mapped = frame_time_sec(idx as f64, SR);
            assert!(
                (mapped - click_t).abs() <= 0.012,
                "click {click_t}: flux peak frame {idx} maps to {mapped}"
            );
        }
    }

    #[test]
    fn cache_file_name_is_colon_safe() {
        assert_eq!(analysis_cache_file_name("blake3:abc123"), "abc123-v4.json");
        assert_eq!(analysis_cache_file_name(""), "audio-v4.json");
    }

    #[test]
    fn features_extract_onsets_and_mel() {
        let samples = click_track(120.0, 0.25, 4, 6.0, false, 0.0, 1);
        let cancel = AtomicBool::new(false);
        let features = extract_features(&samples, SR, &cancel, &mut |_| {}).unwrap();
        assert_eq!(features.mel.len(), features.frame_count * MEL_BANDS);
        assert!(features.onset_total.iter().any(|v| *v > 0.01));
        assert!(features.onset_low.iter().any(|v| *v > 0.005));
    }

    #[test]
    fn detects_tempos_within_tenth_bpm_and_downbeat() {
        for (bpm, offset) in [
            (60.0, 0.31),
            (75.0, 0.17),
            (92.0, 0.52),
            (120.0, 0.25),
            (140.0, 0.41),
            (174.0, 0.23),
        ] {
            let samples = click_track(bpm, offset, 4, 24.0, false, 0.0, 7);
            let result = analyse(&samples);
            assert!(
                (result.bpm - bpm).abs() <= 0.15,
                "bpm {bpm}: got {} (candidates {:?})",
                result.bpm,
                result.bpm_candidates
            );
            assert_eq!(result.beats_per_bar, 4, "bpm {bpm}");
            assert_eq!(result.beat_unit, 4, "bpm {bpm}");
            let err = (result.first_downbeat_sec - offset).abs();
            assert!(
                err <= 0.015,
                "bpm {bpm}: first downbeat {} vs {offset} (off by {err:.3}s)",
                result.first_downbeat_sec
            );
        }
    }

    #[test]
    fn detects_tempo_change_intro_faster_than_main() {
        // S06b regression: 4 bars at 120 BPM, then 16 bars at 90 BPM.
        let offset = 0.3;
        let samples = two_tempo_track(120.0, 4, 90.0, 16, offset);
        let result = analyse(&samples);
        assert!(
            result.tempo_segments.len() >= 2,
            "expected ≥2 tempo segments, got {result:?}"
        );
        let seg0 = &result.tempo_segments[0];
        let seg1 = &result.tempo_segments[1];
        assert!(
            (seg0.bpm - 120.0).abs() <= 2.0,
            "intro bpm {} vs 120 (segments {:?})",
            seg0.bpm,
            result.tempo_segments
        );
        assert!(
            (seg1.bpm - 90.0).abs() <= 2.0,
            "main bpm {} vs 90 (segments {:?})",
            seg1.bpm,
            result.tempo_segments
        );
        assert!(
            (i64::from(seg1.start_bar) - 4).abs() <= 1,
            "change bar {} vs 4",
            seg1.start_bar
        );
        let boundary = offset + 4.0 * 4.0 * 60.0 / 120.0;
        assert!(
            (seg1.start_sec - boundary).abs() <= 0.08,
            "change at {}s vs {boundary}s",
            seg1.start_sec
        );
        assert!(
            (result.bpm - seg0.bpm).abs() < 1e-9,
            "bpm must be segment 0"
        );
    }

    #[test]
    fn constant_tempo_yields_no_segments() {
        let samples = click_track(120.0, 0.25, 4, 30.0, false, 0.0, 5);
        let result = analyse(&samples);
        assert!(
            result.tempo_segments.is_empty(),
            "constant track must not invent segments: {result:?}"
        );
    }

    #[test]
    fn detects_three_four_with_accented_downbeats() {
        let samples = click_track(105.0, 0.38, 3, 24.0, false, 0.0, 3);
        let result = analyse(&samples);
        assert_eq!(result.beats_per_bar, 3, "got {result:?}");
        assert_eq!(result.beat_unit, 4);
        assert!((result.bpm - 105.0).abs() <= 0.3, "got {}", result.bpm);
        assert!(
            (result.first_downbeat_sec - 0.38).abs() <= 0.04,
            "downbeat {}",
            result.first_downbeat_sec
        );
    }

    /// Band-style beat (S06c): kick on 1 and 3, snare on 2 and 4, hi-hat and a
    /// strummed chord on every eighth note at equal loudness — the pattern of
    /// the user's indie-rock beats, where the eighth-note grid explains more
    /// onsets than the quarter-note tactus.
    fn band_beat(bpm: f64, offset: f64, duration_sec: f64, seed: u32) -> Vec<f32> {
        let n = (duration_sec * SR as f64) as usize;
        let mut samples = vec![0.0f32; n];
        let mut noise = rng(seed);
        let hit = |samples: &mut Vec<f32>, at: f64, len_sec: f64, f: &dyn Fn(f64) -> f32| {
            let start = (at * SR as f64).round() as usize;
            for i in 0..(len_sec * SR as f64) as usize {
                if start + i >= samples.len() {
                    break;
                }
                samples[start + i] += f(i as f64 / SR as f64);
            }
        };
        let eighth = 30.0 / bpm;
        let mut k = 0usize;
        loop {
            let t = offset + k as f64 * eighth;
            if t >= duration_sec {
                break;
            }
            // Strummed A-minor chord on every eighth (mid band).
            hit(&mut samples, t, 0.2, &|x| {
                let env = (-x * 18.0).exp();
                [220.0, 261.63, 329.63, 440.0]
                    .iter()
                    .map(|f| (2.0 * std::f64::consts::PI * f * x).sin())
                    .sum::<f64>() as f32
                    * env as f32
                    * 0.16
            });
            // Hi-hat: short high-passed noise burst on every eighth.
            let hat: Vec<f32> = (0..(0.03 * SR as f64) as usize).map(|_| noise()).collect();
            hit(&mut samples, t, 0.03, &|x| {
                let i = ((x * SR as f64) as usize).min(hat.len() - 1);
                hat[i] * (-x * 120.0).exp() as f32 * 0.25
            });
            if k.is_multiple_of(2) {
                let quarter = k / 2;
                if quarter.is_multiple_of(2) {
                    // Kick on beats 1 and 3: pitched-down sine.
                    hit(&mut samples, t, 0.25, &|x| {
                        let f = 50.0 + 70.0 * (-x * 30.0).exp();
                        ((2.0 * std::f64::consts::PI * f * x).sin() * (-x * 14.0).exp()) as f32
                            * 0.9
                    });
                } else {
                    // Snare on beats 2 and 4: body tone + noise.
                    let snare: Vec<f32> =
                        (0..(0.15 * SR as f64) as usize).map(|_| noise()).collect();
                    hit(&mut samples, t, 0.15, &|x| {
                        let i = ((x * SR as f64) as usize).min(snare.len() - 1);
                        ((2.0 * std::f64::consts::PI * 190.0 * x).sin() as f32 * 0.4
                            + snare[i] * 0.45)
                            * (-x * 25.0).exp() as f32
                    });
                }
            }
            k += 1;
        }
        samples
    }

    #[test]
    fn busy_eighths_resolve_to_quarter_tactus_in_four_four() {
        // Regression for the user's beats (S06c): the eighth-note grid used to
        // win (202 instead of 101 BPM) and kick-on-1-and-3 read as 2/4.
        let offset = 0.42;
        let samples = band_beat(101.0, offset, 30.0, 17);
        let result = analyse(&samples);
        assert!(
            (result.bpm - 101.0).abs() <= 0.5,
            "bpm {} (candidates {:?})",
            result.bpm,
            result.bpm_candidates
        );
        assert_eq!(
            (result.beats_per_bar, result.beat_unit),
            (4, 4),
            "meter of {result:?}"
        );
        // The bar line must fall on a kick (beat 1 or 3 of the pattern).
        let half_bar = 2.0 * 60.0 / 101.0;
        let phase = ((result.first_downbeat_sec - offset) / half_bar).rem_euclid(1.0);
        assert!(
            phase.min(1.0 - phase) * half_bar <= 0.03,
            "downbeat {} not on a kick",
            result.first_downbeat_sec
        );
    }

    #[test]
    fn slower_tactus_only_overrides_ambiguous_fast_fits() {
        // Real "it's all my fault" scores: 202 vs 101 → the half tempo wins.
        let fast_first = 0.10;
        let period = 60.0 / 202.0;
        let slow = slower_tactus(
            &[
                (202.0, 0.869, fast_first),
                (101.0, 0.760, fast_first + period),
            ],
            period,
            fast_first,
        );
        let (slow_period, slow_first) = slow.expect("half tempo expected");
        assert!((slow_period - 2.0 * period).abs() < 1e-12);
        assert!(
            (slow_first - (fast_first + period)).abs() < 1e-9,
            "parity of the half fit"
        );
        // A clear 174 BPM click track keeps its tempo (scores from the tests).
        let period = 60.0 / 174.0;
        assert!(slower_tactus(&[(174.0, 0.953, 0.2), (87.0, 0.755, 0.2)], period, 0.2).is_none());
        // Moderate tempos are never halved; nor without a tracked half tempo.
        let period = 60.0 / 140.0;
        assert!(slower_tactus(&[(140.0, 0.70, 0.2), (70.0, 0.69, 0.2)], period, 0.2).is_none());
        let period = 60.0 / 200.0;
        assert!(slower_tactus(&[(200.0, 0.9, 0.2), (150.0, 0.9, 0.2)], period, 0.2).is_none());
    }

    #[test]
    fn detects_swing_eighths_at_beat_tempo() {
        let samples = click_track(96.0, 0.29, 4, 24.0, true, 0.0, 5);
        let result = analyse(&samples);
        assert!(
            (result.bpm - 96.0).abs() <= 0.5,
            "swing bpm got {} (candidates {:?})",
            result.bpm,
            result.bpm_candidates
        );
    }

    #[test]
    fn detects_tempo_under_pink_noise() {
        let samples = click_track(128.0, 0.44, 4, 24.0, false, 0.06, 11);
        let result = analyse(&samples);
        assert!(
            (result.bpm - 128.0).abs() <= 0.3,
            "noisy bpm got {} (candidates {:?})",
            result.bpm,
            result.bpm_candidates
        );
        assert!(
            (result.first_downbeat_sec - 0.44).abs() <= 0.05,
            "noisy downbeat {}",
            result.first_downbeat_sec
        );
    }

    #[test]
    fn silence_is_rejected() {
        let samples = vec![0.0f32; SR as usize * 4];
        let cancel = AtomicBool::new(false);
        let err = analyze_grid(&samples, SR, &cancel, &mut |_| {}).unwrap_err();
        // S16: playable silence gets its own code, not „corrupt file“.
        assert_eq!(err.code(), crate::ErrorCode::SilentAudio);
        assert_eq!(err.code().as_str(), "silentAudio");
    }

    #[test]
    fn trimmed_start_downbeat_is_not_pushed_to_pre_roll() {
        // Tracks trimmed right onto beat 1 (~0.015 s) used to wrap by +1 bar or
        // +1 beat into pre-roll when RMS calibration nudged slightly < 0.
        let samples = click_track(120.0, 0.015, 4, 24.0, false, 0.0, 42);
        let result = analyse(&samples);
        assert!(
            result.first_downbeat_sec <= 0.05,
            "trimmed beat 1 wrapped into pre-roll: {} s",
            result.first_downbeat_sec
        );
    }

    #[test]
    fn equal_kicks_with_opening_chord_keep_downbeat_at_start() {
        // Synthetic beat starting cleanly at `0.08 s` where kicks on beats 1
        // and 3 match in low-end energy (slightly stronger bass on beat 3
        // later), yet beat 1 is a full-strength opening beat with chord
        // changes: beat 1 (`~0.08 s`) must not be cut off into pre-roll.
        let bpm = 96.0;
        let offset = 0.08;
        let period = 60.0 / bpm;
        let duration_sec = 24.0;
        let n = (duration_sec * SR as f64) as usize;
        let mut samples = vec![0.0f32; n];
        let chords = [[220.0, 261.63, 329.63], [196.0, 246.94, 293.66]];
        let mut beat = 0usize;
        loop {
            let t = offset + beat as f64 * period;
            if t >= duration_sec {
                break;
            }
            let bar = beat / 4;
            let in_bar = beat % 4;
            let chord = chords[bar % 2];
            let start = (t * SR as f64).round() as usize;
            let chord_len = ((period * 0.9) * SR as f64) as usize;
            for i in 0..chord_len {
                if start + i >= n {
                    break;
                }
                let x = i as f64 / SR as f64;
                let s: f64 = chord
                    .iter()
                    .map(|&f| (2.0 * std::f64::consts::PI * f * x).sin())
                    .sum();
                samples[start + i] += (s * (-x * 4.5).exp() * 0.14) as f32;
            }
            if in_bar == 0 || in_bar == 2 {
                // Slightly heavier bass kick on beat 3 in later bars.
                let amp = if in_bar == 2 && bar >= 2 { 0.96 } else { 0.90 };
                for i in 0..(0.16 * SR as f64) as usize {
                    if start + i >= n {
                        break;
                    }
                    let x = i as f64 / SR as f64;
                    let f = 52.0 + 68.0 * (-x * 28.0).exp();
                    samples[start + i] += ((2.0 * std::f64::consts::PI * f * x).sin()
                        * (-x * 16.0).exp()
                        * amp) as f32;
                }
            }
            beat += 1;
        }
        let result = analyse(&samples);
        assert!(
            result.first_downbeat_sec <= 0.14,
            "opening beat lost to pre-roll: {} s",
            result.first_downbeat_sec
        );
    }

    #[test]
    fn intro_segment_with_fade_pause_starts_at_beat_one_and_ends_at_drop() {
        // Mirrors the user's real beats ("dizzy" / "it's all my fault"): a 4-bar
        // 102 BPM chord intro starting at 0.07 s, bars 3–4 fading into pause,
        // then an 86 BPM full-band main section dropping cleanly on bar 5.
        let intro_bpm = 102.0;
        let main_bpm = 86.0;
        let offset = 0.07;
        let p0 = 60.0 / intro_bpm;
        let p1 = 60.0 / main_bpm;
        let drop_sec = offset + 16.0 * p0; // exact bar 5 downbeat
        let main_bars = 18;
        let total_sec = drop_sec + main_bars as f64 * 4.0 * p1 + 1.0;
        let n = (total_sec * SR as f64) as usize;
        let mut samples = vec![0.0f32; n];
        // Intro: 102 BPM bars 1–2 strong strums + fade across bar 3 to silence in bar 4.
        for b in 0..12usize {
            let t = offset + b as f64 * p0;
            let amp = if b < 8 {
                if b % 2 == 0 { 0.80 } else { 0.35 }
            } else {
                0.28 * (12 - b) as f64 / 4.0
            };
            let start = (t * SR as f64).round() as usize;
            let f_chord = if (b / 2).is_multiple_of(2) {
                [110.0, 220.0, 329.63]
            } else {
                [146.83, 220.0, 293.66]
            };
            for i in 0..(0.35 * SR as f64) as usize {
                if start + i >= n {
                    break;
                }
                let x = i as f64 / SR as f64;
                let sig: f64 = f_chord
                    .iter()
                    .map(|&f| (2.0 * std::f64::consts::PI * f * x).sin())
                    .sum();
                samples[start + i] += (sig * (-x * 9.0).exp() * amp * 0.25) as f32;
            }
        }
        // Main: 86 BPM kicks on 1 & 3 (3 slightly hotter low-end) + snares on 2 & 4.
        let mut noise = rng(19);
        for b in 0..(main_bars * 4) {
            let t = drop_sec + b as f64 * p1;
            let start = (t * SR as f64).round() as usize;
            let in_bar = b % 4;
            if in_bar == 0 || in_bar == 2 {
                let amp = if in_bar == 2 { 0.94 } else { 0.88 };
                for i in 0..(0.20 * SR as f64) as usize {
                    if start + i >= n {
                        break;
                    }
                    let x = i as f64 / SR as f64;
                    let f = 50.0 + 70.0 * (-x * 28.0).exp();
                    samples[start + i] += ((2.0 * std::f64::consts::PI * f * x).sin()
                        * (-x * 14.0).exp()
                        * amp) as f32;
                }
            } else {
                for i in 0..(0.12 * SR as f64) as usize {
                    if start + i >= n {
                        break;
                    }
                    let x = i as f64 / SR as f64;
                    samples[start + i] += noise() * (-x * 30.0).exp() as f32 * 0.45;
                }
            }
        }
        let result = analyse(&samples);
        assert!(
            result.first_downbeat_sec <= 0.13,
            "segmented intro start shifted into pre-roll: {} s (segments {:?})",
            result.first_downbeat_sec,
            result.tempo_segments
        );
        assert!(
            result.tempo_segments.len() >= 2,
            "expected segmented intro, got {:?}",
            result.tempo_segments
        );
        assert_eq!(
            result.tempo_segments[1].start_bar, 4,
            "drop segment should start at bar 5 (0-based 4): {:?}",
            result.tempo_segments
        );
    }

    #[test]
    fn quiet_pickup_still_keeps_downbeat_on_bar_one() {
        // Genuine weak hi-hat pickup at `0.15 s` before a heavy downbeat at `0.65 s`
        // must keep `first_downbeat_sec ≈ 0.65 s` so true pickups remain pre-roll.
        let mut samples = click_track(120.0, 0.65, 4, 24.0, false, 0.0, 7);
        let pickup_start = (0.15 * SR as f64).round() as usize;
        for i in 0..(0.06 * SR as f64) as usize {
            let x = i as f64 / SR as f64;
            samples[pickup_start + i] += ((2.0 * std::f64::consts::PI * 1_800.0 * x).sin()
                * (-x * 70.0).exp()
                * 0.22) as f32;
        }
        let result = analyse(&samples);
        assert!(
            (result.first_downbeat_sec - 0.65).abs() <= 0.05,
            "genuine pickup pulled downbeat to {} s",
            result.first_downbeat_sec
        );
    }

    #[test]
    fn quiet_intro_before_loud_drop_keeps_downbeat_at_start() {
        // 4 quiet chord bars (constant 100 BPM) starting at 0.09 s before loud
        // drums + bass enter on bar 5: whole-song loud RMS must not push the
        // quiet intro's beat 1 into pre-roll.
        let bpm = 100.0;
        let offset = 0.09;
        let period = 60.0 / bpm;
        let bars = 20usize;
        let total_sec = offset + bars as f64 * 4.0 * period + 1.0;
        let n = (total_sec * SR as f64) as usize;
        let mut samples = vec![0.0f32; n];
        let chords = [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63]];
        for b in 0..(bars * 4) {
            let t = offset + b as f64 * period;
            let bar = b / 4;
            let in_bar = b % 4;
            let start = (t * SR as f64).round() as usize;
            let chord = chords[bar % 2];
            let chord_amp = if bar < 4 { 0.08 } else { 0.20 };
            for i in 0..((period * 0.85) * SR as f64) as usize {
                if start + i >= n {
                    break;
                }
                let x = i as f64 / SR as f64;
                let s: f64 = chord
                    .iter()
                    .map(|&f| (2.0 * std::f64::consts::PI * f * x).sin())
                    .sum();
                samples[start + i] += (s * (-x * 5.0).exp() * chord_amp) as f32;
            }
            if bar >= 4 && (in_bar == 0 || in_bar == 2) {
                let amp = if in_bar == 2 { 0.95 } else { 0.88 };
                for i in 0..(0.18 * SR as f64) as usize {
                    if start + i >= n {
                        break;
                    }
                    let x = i as f64 / SR as f64;
                    let f = 55.0 + 65.0 * (-x * 26.0).exp();
                    samples[start + i] += ((2.0 * std::f64::consts::PI * f * x).sin()
                        * (-x * 14.0).exp()
                        * amp) as f32;
                }
            }
        }
        let result = analyse(&samples);
        assert!(
            result.first_downbeat_sec <= 0.14,
            "quiet intro before loud drop lost to pre-roll: {} s",
            result.first_downbeat_sec
        );
    }

    #[test]
    fn cancellation_aborts_analysis() {
        let samples = click_track(120.0, 0.25, 4, 10.0, false, 0.0, 9);
        let cancel = AtomicBool::new(true);
        let err = analyze_grid(&samples, SR, &cancel, &mut |_| {}).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::Cancelled);
    }
}
