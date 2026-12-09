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

pub mod structure;

/// STFT window size in samples.
pub const FFT_SIZE: usize = 2048;
/// STFT hop size in samples.
pub const HOP_SIZE: usize = 256;
/// Number of log-mel bands.
pub const MEL_BANDS: usize = 96;
/// Algorithm version; part of the on-disk analysis cache file name.
pub const ANALYSIS_ALGO_VERSION: u32 = 1;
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

/// Scores a fitted grid: explained strong onsets + mean onset at beats + prior.
fn score_grid(
    fit: &GridFit,
    onset: &[f32],
    peaks: &[(usize, f32)],
    sample_rate: u32,
    bpm: f64,
) -> f64 {
    let period_frames = fit.period_sec * f64::from(sample_rate) / HOP_SIZE as f64;
    // Mean onset strength at grid beats.
    let duration_frames = onset.len() as f64;
    let mut beat_sum = 0.0f32;
    let mut beat_n = 0usize;
    let mut t = fit.first_beat_sec;
    let duration = duration_frames * HOP_SIZE as f64 / f64::from(sample_rate);
    while t < duration {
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
        total += f64::from(mag);
        let time = frame_time_sec(frame as f64, sample_rate);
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

/// Chooses meter and downbeat phase by scoring low-band evidence on downbeats.
///
/// Two complementary cues are combined: the low-band spectral flux (attack)
/// and the sustained low-band energy around the beat. Flux alone is fooled by
/// the broadband attack transient of high clicks; energy alone lags attacks.
/// Both are sampled as a maximum in a small window because flux peaks are
/// 1–2 frames wide and their centre wobbles with the window phase.
fn detect_meter(
    onset_low_norm: &[f32],
    low_energy_norm: &[f32],
    fit: &GridFit,
    sample_rate: u32,
) -> MeterChoice {
    let duration = onset_low_norm.len() as f64 * HOP_SIZE as f64 / f64::from(sample_rate);
    let beat_flux = |sec: f64| -> f32 {
        let centre = sec_to_frame(sec, sample_rate);
        (-2..=2)
            .map(|d| envelope_at(onset_low_norm, centre + f64::from(d)))
            .fold(0.0f32, f32::max)
    };
    let beat_energy = |sec: f64| -> f32 {
        // Energy peaks when the beat sits near the window centre.
        let centre = (sec * f64::from(sample_rate) - (FFT_SIZE / 2) as f64) / HOP_SIZE as f64;
        (-3..=3)
            .map(|d| envelope_at(low_energy_norm, centre + f64::from(d)))
            .fold(0.0f32, f32::max)
    };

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
        let mut best: Option<(usize, f64)> = None;
        for phase in 0..phases {
            let (mut d_flux, mut d_energy, mut d_n) = (0.0f32, 0.0f32, 0usize);
            let (mut o_flux, mut o_energy, mut o_n) = (0.0f32, 0.0f32, 0usize);
            let mut beat_index = 0usize;
            loop {
                let t = fit.first_beat_sec + beat_index as f64 * fit.period_sec;
                if t >= duration {
                    break;
                }
                if beat_index % phases == phase {
                    d_flux += beat_flux(t);
                    d_energy += beat_energy(t);
                    d_n += 1;
                } else {
                    o_flux += beat_flux(t);
                    o_energy += beat_energy(t);
                    o_n += 1;
                }
                beat_index += 1;
                if beat_index > 100_000 {
                    break;
                }
            }
            if d_n == 0 {
                continue;
            }
            let mean = |sum: f32, n: usize| {
                if n > 0 {
                    f64::from(sum / n as f32)
                } else {
                    0.0
                }
            };
            let (down_flux, down_energy) = (mean(d_flux, d_n), mean(d_energy, d_n));
            let (other_flux, other_energy) = (mean(o_flux, o_n), mean(o_energy, o_n));
            let score = 0.45 * down_energy
                + 0.25 * (down_energy - other_energy)
                + 0.35 * down_flux
                + 0.20 * (down_flux - other_flux).max(-0.5)
                + prior;
            if best.is_none_or(|(_, s)| score > s) {
                best = Some((phase, score));
            }
        }
        if let Some((phase, score)) = best {
            candidates.push(MeterChoice {
                beats_per_bar,
                beat_unit,
                tact_per_bar,
                bpm: 60.0 / unit_period,
                phase,
                score,
                margin: 0.0,
            });
        }
    }
    candidates.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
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

fn refine_downbeat_phase(samples: &[f32], sample_rate: u32, analysis: &mut GridAnalysis) {
    let sr = f64::from(sample_rate);
    // `bpm` counts beat units (plan §2.3), so the unit period is just 60/bpm.
    let unit_sec = 60.0 / analysis.bpm;
    if unit_sec <= 0.0 || samples.is_empty() || sample_rate == 0 {
        return;
    }
    const WIN: usize = 192;
    const HOP: usize = 64;
    let blocks = samples.len() / HOP;
    if blocks < 4 {
        return;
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

    let duration = samples.len() as f64 / sr;
    let mut beat_blocks: Vec<i64> = Vec::new();
    let mut t = analysis.first_downbeat_sec;
    while t < duration - 0.05 {
        beat_blocks.push((t * sr / HOP as f64).round() as i64);
        t += unit_sec;
    }
    if beat_blocks.len() < 4 {
        return;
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
        return;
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
        return;
    }
    let bar_sec = unit_sec * analysis.beats_per_bar as f64;
    let mut first = analysis.first_downbeat_sec + shift_sec;
    while first < 0.0 && bar_sec > 0.0 {
        first += bar_sec;
    }
    while first - bar_sec >= 0.0 && bar_sec > 0.0 {
        first -= bar_sec;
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
    refine_downbeat_phase(samples, sample_rate, &mut analysis);
    Ok(analysis)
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
    if features.frame_count < 16 || onset.iter().all(|v| *v <= 0.01) {
        return Err(Error::CorruptFile(
            "audio has no detectable onsets (silence?)".into(),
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
    let final_period = 60.0 / final_bpm;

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
    let meter = detect_meter(&onset_low, &low_energy, &fit, features.sample_rate);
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

    // Confidence: grid score, fit quality and meter margin.
    let fit_quality = (-(final_rms / final_period) * 10.0).exp().clamp(0.0, 1.0);
    let meter_quality = (0.45 + meter.margin * 2.0).clamp(0.0, 1.0);
    let confidence =
        (0.45 * best.score.clamp(0.0, 1.0) + 0.35 * fit_quality + 0.20 * meter_quality)
            .clamp(0.0, 1.0);
    let tempo_stability = (1.0 - (final_rms / final_period).clamp(0.0, 1.0)).clamp(0.0, 1.0);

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
    // The snapped tempo leads the list when it is not already first.
    if bpm_candidates
        .first()
        .is_none_or(|c| (c.bpm - final_bpm).abs() > 0.3)
    {
        bpm_candidates.insert(
            0,
            BpmCandidate {
                bpm: final_bpm,
                score: best.score,
            },
        );
        bpm_candidates.truncate(5);
    }

    on_progress(AnalysisProgress {
        stage: AnalysisStage::DetectingMeter,
        percent: 100,
    });

    Ok(GridAnalysis {
        bpm: meter.bpm,
        beats_per_bar: meter.beats_per_bar,
        beat_unit: meter.beat_unit,
        first_downbeat_sec: first_downbeat,
        confidence,
        bpm_candidates,
        tempo_stability,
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
        assert_eq!(analysis_cache_file_name("blake3:abc123"), "abc123-v1.json");
        assert_eq!(analysis_cache_file_name(""), "audio-v1.json");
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
        assert_eq!(err.code(), crate::ErrorCode::CorruptFile);
    }

    #[test]
    fn cancellation_aborts_analysis() {
        let samples = click_track(120.0, 0.25, 4, 10.0, false, 0.0, 9);
        let cancel = AtomicBool::new(true);
        let err = analyze_grid(&samples, SR, &cancel, &mut |_| {}).unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::Cancelled);
    }
}
