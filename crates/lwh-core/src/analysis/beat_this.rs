//! Optional ML grid analysis with *Beat This!* (CPJKU, ISMIR 2024; plan S14, D55).
//!
//! Everything in this module is plain Rust and always compiled, so the front
//! end, the chunked inference driver, the peak picker and the grid derivation
//! are unit-tested without ONNX Runtime. Only [`onnx`] (Cargo feature `ml`)
//! talks to the model.
//!
//! Pipeline (identical to the upstream inference code at revision
//! `b95c8ab0c58c2d9fcfd40508ae8dffbc05ac4f5c`):
//!
//! 1. [`LogMelFrontend`]: 22 050 Hz mono → centred STFT (`n_fft` 1024, periodic
//!    Hann, reflect padding, hop 441 = 50 fps, magnitude normalised by
//!    `1/sqrt(n_fft)`) → 128 Slaney-scale triangular mel bands 30 Hz–11 kHz
//!    (no area normalisation) → `ln(1 + 1000·x)` (torchaudio `MelSpectrogram`
//!    with `normalized="frame_length"`, `power=1`).
//! 2. [`predict_chunked`]: 1500-frame chunks overlapping by a 6-frame border,
//!    last chunk aligned to the end, earlier chunks win (`keep_first`).
//! 3. [`pick_peaks`]: the upstream "minimal" post-processor (local maxima in
//!    ±3 frames above logit 0, adjacent peaks merged, downbeats snapped to the
//!    nearest beat), plus a parabolic sub-frame refinement for grid fitting.
//! 4. [`derive_grid`]: beat gaps filled, meter and bar phase from the downbeat
//!    activations, tempo segments where the bar tempo changes, a constant fit
//!    per segment (BPM snapped to whole/half values when free).

use std::sync::atomic::{AtomicBool, Ordering};

use num_complex::Complex;
use realfft::RealFftPlanner;
use serde::{Deserialize, Serialize};

use super::{AnalysisProgress, AnalysisStage, BpmCandidate, GridAnalysis};
use crate::project::TempoSegment;
use crate::{Error, Result};

#[cfg(feature = "ml")]
pub mod onnx;

/// Sample rate the model was trained on (Hz).
pub const SAMPLE_RATE: u32 = 22_050;
/// STFT size in samples.
pub const N_FFT: usize = 1024;
/// STFT hop in samples (441 → 50 frames per second).
pub const HOP: usize = 441;
/// Number of mel bands.
pub const N_MELS: usize = 128;
/// Lowest mel filter edge (Hz).
pub const F_MIN: f64 = 30.0;
/// Highest mel filter edge (Hz).
pub const F_MAX: f64 = 11_000.0;
/// Frames per second of the spectrogram and the model output.
pub const FPS: f64 = 50.0;
/// Chunk length used by the upstream inference (frames, 30 s).
pub const CHUNK_FRAMES: usize = 1500;
/// Frames discarded at either chunk edge (upstream `border_size`).
pub const BORDER_FRAMES: usize = 6;
/// Version of the ML grid derivation; part of the ML cache file name.
pub const ML_ALGO_VERSION: u32 = 1;

/// Downloadable *Beat This!* checkpoint (ONNX export).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum MlModelVariant {
    /// `small0`: 2.1 M parameters, ~10 MB, fast on any CPU.
    #[default]
    Small0,
    /// `final0`: 20.3 M parameters, ~83 MB, the most accurate checkpoint.
    Final0,
}

/// Immutable download metadata of one model variant.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ModelInfo {
    /// Variant described.
    pub variant: MlModelVariant,
    /// File name below the models directory.
    pub file_name: &'static str,
    /// Commit-pinned download URL (contents never change under this URL).
    pub url: &'static str,
    /// Expected SHA-256 of the file (lower-case hex).
    pub sha256: &'static str,
    /// Expected size in bytes.
    pub bytes: u64,
    /// Parameter count in millions (for the UI).
    pub parameters_millions: f64,
}

/// Hugging Face commit the model URLs are pinned to (OpenMIRLab FP32 export of
/// the official checkpoints, verified against unpatched PyTorch).
pub const MODEL_REPO_COMMIT: &str = "1677583e5382330c61ea206c5b84a1460f5cbe0a";

const SMALL0: ModelInfo = ModelInfo {
    variant: MlModelVariant::Small0,
    file_name: "beat_this_small0.onnx",
    url: "https://huggingface.co/openmirlab/beat-this-onnx/resolve/1677583e5382330c61ea206c5b84a1460f5cbe0a/beat_this_small0.onnx",
    sha256: "74b5d843cf6ace5fd67045b3fa3825a1ed1d4c04ccc6063631484efa2455846d",
    bytes: 10_557_237,
    parameters_millions: 2.1,
};

const FINAL0: ModelInfo = ModelInfo {
    variant: MlModelVariant::Final0,
    file_name: "beat_this_final0.onnx",
    url: "https://huggingface.co/openmirlab/beat-this-onnx/resolve/1677583e5382330c61ea206c5b84a1460f5cbe0a/beat_this_final0.onnx",
    sha256: "44405c59fe2448e89bada9b2aba865268f510a4e7643cec91023fdf92497981d",
    bytes: 83_164_295,
    parameters_millions: 20.3,
};

impl MlModelVariant {
    /// All variants, smallest first.
    pub const ALL: [Self; 2] = [Self::Small0, Self::Final0];

    /// Download metadata of this variant.
    pub const fn info(self) -> &'static ModelInfo {
        match self {
            Self::Small0 => &SMALL0,
            Self::Final0 => &FINAL0,
        }
    }

    /// Stable short name (`small0`, `final0`).
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Small0 => "small0",
            Self::Final0 => "final0",
        }
    }
}

/// Which analyser produced a grid; selects the cache file (plan S14).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum AnalysisMethod {
    /// Built-in DSP analysis (S05/S06b, always available).
    #[default]
    Dsp,
    /// *Beat This!* `small0`.
    Small0,
    /// *Beat This!* `final0`.
    Final0,
}

impl From<MlModelVariant> for AnalysisMethod {
    fn from(variant: MlModelVariant) -> Self {
        match variant {
            MlModelVariant::Small0 => Self::Small0,
            MlModelVariant::Final0 => Self::Final0,
        }
    }
}

/// Cache file name of a grid analysis for `hash` produced by `method`.
///
/// DSP keeps the S05 name (`<hash>-v<algo>.json`) so existing caches stay
/// valid; ML results live in `<hash>-ml-<variant>-v<ml-algo>.json`, so
/// switching between DSP, `small0` and `final0` never hits a foreign entry.
pub fn grid_cache_file_name(hash: &str, method: AnalysisMethod) -> String {
    let variant = match method {
        AnalysisMethod::Dsp => return super::analysis_cache_file_name(hash),
        AnalysisMethod::Small0 => MlModelVariant::Small0,
        AnalysisMethod::Final0 => MlModelVariant::Final0,
    };
    let dsp = super::analysis_cache_file_name(hash);
    let stem = dsp.rsplit_once("-v").map_or(dsp.as_str(), |(stem, _)| stem);
    format!("{stem}-ml-{}-v{ML_ALGO_VERSION}.json", variant.as_str())
}

fn check_cancelled(cancel: &AtomicBool) -> Result<()> {
    if cancel.load(Ordering::Relaxed) {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Front end
// ---------------------------------------------------------------------------

fn slaney_hz_to_mel(hz: f64) -> f64 {
    const F_SP: f64 = 200.0 / 3.0;
    const MIN_LOG_HZ: f64 = 1000.0;
    let min_log_mel = MIN_LOG_HZ / F_SP;
    let logstep = 6.4f64.ln() / 27.0;
    if hz >= MIN_LOG_HZ {
        min_log_mel + (hz / MIN_LOG_HZ).ln() / logstep
    } else {
        hz / F_SP
    }
}

fn slaney_mel_to_hz(mel: f64) -> f64 {
    const F_SP: f64 = 200.0 / 3.0;
    const MIN_LOG_HZ: f64 = 1000.0;
    let min_log_mel = MIN_LOG_HZ / F_SP;
    let logstep = 6.4f64.ln() / 27.0;
    if mel >= min_log_mel {
        MIN_LOG_HZ * (logstep * (mel - min_log_mel)).exp()
    } else {
        F_SP * mel
    }
}

/// One triangular mel filter as a contiguous run of FFT-bin weights.
#[derive(Debug, Clone)]
struct MelFilter {
    first_bin: usize,
    weights: Vec<f32>,
}

/// torchaudio-compatible log-mel front end of *Beat This!*.
pub struct LogMelFrontend {
    window: Vec<f32>,
    filters: Vec<MelFilter>,
    fft: std::sync::Arc<dyn realfft::RealToComplex<f32>>,
}

impl std::fmt::Debug for LogMelFrontend {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LogMelFrontend")
            .field("n_fft", &N_FFT)
            .field("n_mels", &self.filters.len())
            .finish()
    }
}

impl Default for LogMelFrontend {
    fn default() -> Self {
        Self::new()
    }
}

impl LogMelFrontend {
    /// Builds the window, the filter bank and the FFT plan.
    pub fn new() -> Self {
        // torch.hann_window(n_fft) is periodic.
        let window = (0..N_FFT)
            .map(|n| {
                (0.5 - 0.5 * (2.0 * std::f64::consts::PI * n as f64 / N_FFT as f64).cos()) as f32
            })
            .collect();
        let n_freqs = N_FFT / 2 + 1;
        let nyquist = f64::from(SAMPLE_RATE / 2);
        let all_freqs: Vec<f64> = (0..n_freqs)
            .map(|i| nyquist * i as f64 / (n_freqs - 1) as f64)
            .collect();
        let m_min = slaney_hz_to_mel(F_MIN);
        let m_max = slaney_hz_to_mel(F_MAX);
        let f_pts: Vec<f64> = (0..N_MELS + 2)
            .map(|i| slaney_mel_to_hz(m_min + (m_max - m_min) * i as f64 / (N_MELS + 1) as f64))
            .collect();
        let mut filters = Vec::with_capacity(N_MELS);
        for m in 0..N_MELS {
            let (lo, mid, hi) = (f_pts[m], f_pts[m + 1], f_pts[m + 2]);
            let mut first_bin = None;
            let mut weights = Vec::new();
            for (bin, &freq) in all_freqs.iter().enumerate() {
                let down = (freq - lo) / (mid - lo);
                let up = (hi - freq) / (hi - mid);
                let w = down.min(up).max(0.0);
                if w > 0.0 {
                    if first_bin.is_none() {
                        first_bin = Some(bin);
                    }
                    weights.push(w as f32);
                } else if first_bin.is_some() {
                    break;
                }
            }
            filters.push(MelFilter {
                first_bin: first_bin.unwrap_or(0),
                weights,
            });
        }
        let mut planner = RealFftPlanner::<f32>::default();
        Self {
            window,
            filters,
            fft: planner.plan_fft_forward(N_FFT),
        }
    }

    /// Number of frames for `len` samples (centred STFT: `1 + len / hop`).
    pub const fn frame_count(len: usize) -> usize {
        1 + len / HOP
    }

    /// Computes the `frames × 128` log-mel spectrogram (row-major) of a
    /// 22 050 Hz mono buffer.
    pub fn compute(&self, samples: &[f32], cancel: &AtomicBool) -> Result<Vec<f32>> {
        if samples.is_empty() {
            return Err(Error::InvalidArgument("empty audio buffer".into()));
        }
        let frames = Self::frame_count(samples.len());
        let half = (N_FFT / 2) as isize;
        let len = samples.len() as isize;
        // torch `reflect` padding (edge sample not repeated); short buffers
        // reflect repeatedly instead of failing.
        let reflect = |mut i: isize| -> f32 {
            if len == 1 {
                return samples[0];
            }
            let period = 2 * (len - 1);
            i = i.rem_euclid(period);
            if i >= len {
                i = period - i;
            }
            samples[i as usize]
        };
        let norm = 1.0 / (N_FFT as f32).sqrt();
        let mut input = self.fft.make_input_vec();
        let mut spectrum: Vec<Complex<f32>> = self.fft.make_output_vec();
        let mut magnitude = vec![0.0f32; N_FFT / 2 + 1];
        let mut out = vec![0.0f32; frames * N_MELS];
        for frame in 0..frames {
            if frame % 512 == 0 {
                check_cancelled(cancel)?;
            }
            let start = (frame * HOP) as isize - half;
            if start >= 0 && start + N_FFT as isize <= len {
                let s = start as usize;
                for (i, slot) in input.iter_mut().enumerate() {
                    *slot = samples[s + i] * self.window[i];
                }
            } else {
                for (i, slot) in input.iter_mut().enumerate() {
                    *slot = reflect(start + i as isize) * self.window[i];
                }
            }
            self.fft
                .process(&mut input, &mut spectrum)
                .map_err(|e| Error::InvalidArgument(format!("fft failed: {e}")))?;
            for (m, c) in magnitude.iter_mut().zip(&spectrum) {
                *m = c.norm() * norm;
            }
            let row = &mut out[frame * N_MELS..(frame + 1) * N_MELS];
            for (slot, filter) in row.iter_mut().zip(&self.filters) {
                let mut acc = 0.0f32;
                for (k, w) in filter.weights.iter().enumerate() {
                    acc += magnitude[filter.first_bin + k] * w;
                }
                *slot = (1000.0 * acc).ln_1p();
            }
        }
        Ok(out)
    }
}

// ---------------------------------------------------------------------------
// Chunked inference
// ---------------------------------------------------------------------------

/// Chunk start frames of the upstream `split_piece` (`avoid_short_end`).
pub fn chunk_starts(frames: usize, chunk: usize, border: usize) -> Vec<isize> {
    let (frames_i, chunk_i, border_i) = (frames as isize, chunk as isize, border as isize);
    let step = (chunk_i - 2 * border_i).max(1);
    let mut starts = Vec::new();
    let mut s = -border_i;
    while s < frames_i - border_i {
        starts.push(s);
        s += step;
    }
    if frames_i > chunk_i - 2 * border_i
        && let Some(last) = starts.last_mut()
    {
        *last = frames_i - (chunk_i - border_i);
    }
    starts
}

/// Model callback: a chunk (`rows × 128`, row-major) and its row count in,
/// beat and downbeat logits (`rows` each) out.
pub type ChunkModel<'a> = dyn FnMut(&[f32], usize) -> Result<(Vec<f32>, Vec<f32>)> + 'a;

/// Frame-wise beat and downbeat logits of a whole piece.
#[derive(Debug, Clone, PartialEq)]
pub struct FrameLogits {
    /// Beat logits, one per frame.
    pub beat: Vec<f32>,
    /// Downbeat logits, one per frame.
    pub downbeat: Vec<f32>,
}

/// Runs `model` over 1500-frame chunks of `spect` (`frames × 128`) exactly
/// like the upstream `split_predict_aggregate` and returns piece-level logits.
///
/// `model` receives a chunk (`rows × 128`, row-major) and returns its beat
/// and downbeat logits (`rows` each). Progress covers 10–90 %.
pub fn predict_chunked(
    spect: &[f32],
    model: &mut ChunkModel<'_>,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<FrameLogits> {
    let frames = spect.len() / N_MELS;
    if frames == 0 {
        return Err(Error::InvalidArgument("empty spectrogram".into()));
    }
    let starts = chunk_starts(frames, CHUNK_FRAMES, BORDER_FRAMES);
    let mut beat = vec![-1000.0f32; frames];
    let mut downbeat = vec![-1000.0f32; frames];
    let border = BORDER_FRAMES as isize;
    let mut chunk_buf: Vec<f32> = Vec::new();
    // `keep_first`: later chunks are written first, earlier ones overwrite.
    let total = starts.len();
    for (done, &start) in starts.iter().rev().enumerate() {
        check_cancelled(cancel)?;
        let from = start.max(0) as usize;
        let to = ((start + CHUNK_FRAMES as isize).min(frames as isize)) as usize;
        let left = (-start).max(0) as usize;
        let right = (start + CHUNK_FRAMES as isize - frames as isize).clamp(0, border) as usize;
        let rows = left + (to - from) + right;
        chunk_buf.clear();
        chunk_buf.resize(left * N_MELS, 0.0);
        chunk_buf.extend_from_slice(&spect[from * N_MELS..to * N_MELS]);
        chunk_buf.resize(rows * N_MELS, 0.0);
        let (b, d) = model(&chunk_buf, rows)?;
        if b.len() != rows || d.len() != rows {
            return Err(Error::Inference(format!(
                "model returned {}/{} frames for a {rows}-frame chunk",
                b.len(),
                d.len()
            )));
        }
        if rows > 2 * BORDER_FRAMES {
            let kept = rows - 2 * BORDER_FRAMES;
            let dst = (start + border) as usize;
            let n = kept.min(frames.saturating_sub(dst));
            beat[dst..dst + n].copy_from_slice(&b[BORDER_FRAMES..BORDER_FRAMES + n]);
            downbeat[dst..dst + n].copy_from_slice(&d[BORDER_FRAMES..BORDER_FRAMES + n]);
        }
        on_progress(AnalysisProgress {
            stage: AnalysisStage::TrackingBeats,
            percent: 10 + (80 * (done + 1) / total.max(1)) as u32,
        });
    }
    Ok(FrameLogits { beat, downbeat })
}

// ---------------------------------------------------------------------------
// Peak picking
// ---------------------------------------------------------------------------

/// Beat and downbeat events of the upstream "minimal" post-processor.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct BeatEvents {
    /// Beat times in seconds (frame / 50, adjacent peaks averaged).
    pub beats: Vec<f64>,
    /// Downbeat times in seconds, snapped to the nearest beat.
    pub downbeats: Vec<f64>,
    /// Beat times refined to sub-frame precision (parabolic interpolation of
    /// the logits around each integer peak); same length as `beats`.
    pub beats_refined: Vec<f64>,
}

fn sigmoid(x: f32) -> f64 {
    1.0 / (1.0 + (-f64::from(x)).exp())
}

/// Local maxima within ±3 frames (70 ms) with logit > 0, as frame indices.
fn local_peaks(logits: &[f32]) -> Vec<usize> {
    let n = logits.len();
    (0..n)
        .filter(|&t| {
            let v = logits[t];
            if v <= 0.0 {
                return false;
            }
            let lo = t.saturating_sub(3);
            let hi = (t + 3).min(n - 1);
            logits[lo..=hi].iter().all(|&o| o <= v)
        })
        .collect()
}

/// Upstream `deduplicate_peaks(width=1)`: runs of adjacent frames → mean.
fn deduplicate(peaks: &[usize]) -> Vec<f64> {
    let mut out = Vec::new();
    let mut iter = peaks.iter();
    let Some(&first) = iter.next() else {
        return out;
    };
    let mut p = first as f64;
    let mut last = first;
    let mut c = 1.0;
    for &p2 in iter {
        if p2 - last <= 1 {
            c += 1.0;
            p += (p2 as f64 - p) / c;
        } else {
            out.push(p);
            p = p2 as f64;
            c = 1.0;
        }
        last = p2;
    }
    out.push(p);
    out
}

fn refine_frame(logits: &[f32], frame: f64) -> f64 {
    if frame.fract() != 0.0 {
        return frame;
    }
    let t = frame as usize;
    if t == 0 || t + 1 >= logits.len() {
        return frame;
    }
    let (a, b, c) = (
        f64::from(logits[t - 1]),
        f64::from(logits[t]),
        f64::from(logits[t + 1]),
    );
    let denom = a - 2.0 * b + c;
    if denom >= -1e-9 {
        return frame;
    }
    frame + (0.5 * (a - c) / denom).clamp(-0.5, 0.5)
}

/// Picks beats and downbeats from frame logits (upstream "minimal").
pub fn pick_peaks(logits: &FrameLogits) -> BeatEvents {
    let beat_frames = deduplicate(&local_peaks(&logits.beat));
    let down_frames = deduplicate(&local_peaks(&logits.downbeat));
    let beats: Vec<f64> = beat_frames.iter().map(|f| f / FPS).collect();
    let beats_refined = beat_frames
        .iter()
        .map(|&f| refine_frame(&logits.beat, f) / FPS)
        .collect();
    let mut downbeats: Vec<f64> = Vec::new();
    if !beats.is_empty() {
        for f in &down_frames {
            let t = f / FPS;
            let nearest = beats
                .iter()
                .copied()
                .min_by(|a, b| {
                    (a - t)
                        .abs()
                        .partial_cmp(&(b - t).abs())
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .unwrap_or(t);
            if !downbeats.iter().any(|d| (d - nearest).abs() < 1e-9) {
                downbeats.push(nearest);
            }
        }
        downbeats.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    }
    BeatEvents {
        beats,
        downbeats,
        beats_refined,
    }
}

// ---------------------------------------------------------------------------
// Grid derivation
// ---------------------------------------------------------------------------

/// Relative bar-tempo change that starts a new tempo segment (as D39).
const SEGMENT_TEMPO_TOLERANCE: f64 = 0.045;
/// Minimum segment length in bars.
const MIN_SEGMENT_BARS: usize = 2;
/// 3/4 must beat 4/4 by this downbeat contrast margin.
const TRIPLE_METER_MARGIN: f64 = 0.08;

fn median(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mid = sorted.len() / 2;
    if sorted.len().is_multiple_of(2) {
        0.5 * (sorted[mid - 1] + sorted[mid])
    } else {
        sorted[mid]
    }
}

/// One beat of the regularised sequence.
#[derive(Debug, Clone, Copy)]
struct GridBeat {
    time: f64,
    /// Downbeat probability at this beat (`None` for gap-filled beats).
    downbeat: Option<f64>,
    /// Beat probability (`0` for gap-filled beats).
    strength: f64,
}

fn activation_near(logits: &[f32], time: f64) -> f32 {
    let frame = (time * FPS).round() as isize;
    let lo = (frame - 2).max(0) as usize;
    let hi = ((frame + 2).max(0) as usize).min(logits.len().saturating_sub(1));
    if logits.is_empty() || lo > hi {
        return -1000.0;
    }
    logits[lo..=hi]
        .iter()
        .copied()
        .fold(f32::NEG_INFINITY, f32::max)
}

/// Removes spurious extra beats and fills gaps so that consecutive beats are
/// one tactus period apart (silent breaks keep the beat count right).
fn regularise(times: &[f64], logits: &FrameLogits) -> Vec<GridBeat> {
    let mut beats: Vec<GridBeat> = times
        .iter()
        .map(|&t| GridBeat {
            time: t,
            downbeat: Some(sigmoid(activation_near(&logits.downbeat, t))),
            strength: sigmoid(activation_near(&logits.beat, t)),
        })
        .collect();
    let local_period = |beats: &[GridBeat], i: usize| -> f64 {
        let lo = i.saturating_sub(8);
        let hi = (i + 9).min(beats.len());
        let ibis: Vec<f64> = beats[lo..hi]
            .windows(2)
            .map(|w| w[1].time - w[0].time)
            .collect();
        median(&ibis)
    };
    // Drop the weaker of two beats closer than ~half a period.
    let mut i = 0;
    while i + 1 < beats.len() {
        let period = local_period(&beats, i);
        if period > 0.0 && beats[i + 1].time - beats[i].time < 0.55 * period {
            let drop = if beats[i].strength < beats[i + 1].strength {
                i
            } else {
                i + 1
            };
            beats.remove(drop);
        } else {
            i += 1;
        }
    }
    // Fill gaps of k periods with k−1 interpolated beats.
    let mut out: Vec<GridBeat> = Vec::with_capacity(beats.len());
    for i in 0..beats.len() {
        out.push(beats[i]);
        if i + 1 < beats.len() {
            let gap = beats[i + 1].time - beats[i].time;
            let period = local_period(&beats, i);
            if period > 0.0 {
                let k = (gap / period).round() as usize;
                if (2..=64).contains(&k) {
                    for j in 1..k {
                        out.push(GridBeat {
                            time: beats[i].time + gap * j as f64 / k as f64,
                            downbeat: None,
                            strength: 0.0,
                        });
                    }
                }
            }
        }
    }
    out
}

/// Downbeat contrast of bar length `per_bar` at phase `phase`: mean downbeat
/// probability on the phase beats minus the mean on all other beats.
fn meter_contrast(beats: &[GridBeat], per_bar: usize, phase: usize) -> f64 {
    let (mut on, mut n_on, mut off, mut n_off) = (0.0, 0usize, 0.0, 0usize);
    for (i, b) in beats.iter().enumerate() {
        let Some(p) = b.downbeat else {
            continue;
        };
        if i % per_bar == phase {
            on += p;
            n_on += 1;
        } else {
            off += p;
            n_off += 1;
        }
    }
    if n_on == 0 || n_off == 0 {
        return f64::NEG_INFINITY;
    }
    on / n_on as f64 - off / n_off as f64
}

/// Least-squares line `time = intercept + slope · index`; returns
/// `(slope, intercept, rms)`.
fn fit_line(points: &[(f64, f64)]) -> Option<(f64, f64, f64)> {
    if points.len() < 2 {
        return None;
    }
    let n = points.len() as f64;
    let mx = points.iter().map(|p| p.0).sum::<f64>() / n;
    let my = points.iter().map(|p| p.1).sum::<f64>() / n;
    let sxx: f64 = points.iter().map(|p| (p.0 - mx).powi(2)).sum();
    if sxx <= 0.0 {
        return None;
    }
    let sxy: f64 = points.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum();
    let slope = sxy / sxx;
    let intercept = my - slope * mx;
    let rms = (points
        .iter()
        .map(|p| (p.1 - intercept - slope * p.0).powi(2))
        .sum::<f64>()
        / n)
        .sqrt();
    Some((slope, intercept, rms))
}

/// Robust fit: least squares, then once more without residuals > 35 ms.
fn fit_line_robust(points: &[(f64, f64)]) -> Option<(f64, f64, f64)> {
    let (slope, intercept, _) = fit_line(points)?;
    let kept: Vec<(f64, f64)> = points
        .iter()
        .copied()
        .filter(|p| (p.1 - intercept - slope * p.0).abs() <= 0.035)
        .collect();
    if kept.len() >= points.len() / 2 && kept.len() >= 2 {
        fit_line(&kept)
    } else {
        fit_line(points)
    }
}

/// Snaps the BPM of a fit to a whole or half value when the phase-only refit
/// barely changes the residual (musical tempos are usually round).
fn snap_fit(points: &[(f64, f64)], slope: f64, intercept: f64, rms: f64) -> (f64, f64) {
    let bpm = 60.0 / slope;
    for snap in [bpm.round(), (bpm * 2.0).round() / 2.0] {
        if snap <= 0.0 || (snap - bpm).abs() < 1e-9 {
            continue;
        }
        let period = 60.0 / snap;
        let offsets: Vec<f64> = points.iter().map(|p| p.1 - period * p.0).collect();
        let new_intercept = median(&offsets);
        let residuals: Vec<f64> = points
            .iter()
            .map(|p| (p.1 - new_intercept - period * p.0).abs())
            .filter(|r| *r <= 0.035)
            .collect();
        if residuals.is_empty() {
            continue;
        }
        let new_rms =
            (residuals.iter().map(|r| r * r).sum::<f64>() / residuals.len() as f64).sqrt();
        if new_rms <= (rms * 2.0).max(rms + 0.004) {
            return (period, new_intercept);
        }
    }
    (slope, intercept)
}

fn best_phase(beats: &[GridBeat], per_bar: usize) -> (usize, f64) {
    (0..per_bar)
        .map(|p| (p, meter_contrast(beats, per_bar, p)))
        .fold((0, f64::NEG_INFINITY), |a, b| if b.1 > a.1 { b } else { a })
}

/// Keeps every second beat of `beats[from..to]`, choosing the parity whose
/// beats carry more downbeat and beat activation.
fn decimate_range(beats: &[GridBeat], from: usize, to: usize) -> Vec<GridBeat> {
    let score = |parity: usize| -> f64 {
        (from..to)
            .filter(|i| (i - from) % 2 == parity)
            .map(|i| 2.0 * beats[i].downbeat.unwrap_or(0.0) + beats[i].strength)
            .sum()
    };
    let parity = usize::from(score(1) > score(0));
    let mut out: Vec<GridBeat> = beats[..from].to_vec();
    out.extend(
        (from..to)
            .filter(|i| (i - from) % 2 == parity)
            .map(|i| beats[i]),
    );
    out.extend_from_slice(&beats[to..]);
    out
}

/// Brings the beats onto one metrical level (plan D40: count like musicians):
/// when the downbeats repeat every 6 or 8 tracked beats the model tracked
/// eighths, so every second beat is dropped; runs of ≥ 6 beats at about half
/// the dominant period (a double-time stretch of the tracker) are thinned
/// out the same way, half-time stretches get midpoints.
fn normalise_metrical_level(mut beats: Vec<GridBeat>) -> Vec<GridBeat> {
    if beats.len() < 16 {
        return beats;
    }
    let level = best_phase(&beats, 3).1.max(best_phase(&beats, 4).1);
    let double = best_phase(&beats, 6).1.max(best_phase(&beats, 8).1);
    let ibis: Vec<f64> = beats.windows(2).map(|w| w[1].time - w[0].time).collect();
    // Only when the halved tempo stays a plausible tactus (≥ 55 BPM).
    if double > level + 0.1 && median(&ibis) * 2.0 <= 60.0 / 55.0 {
        beats = decimate_range(&beats, 0, beats.len());
    }
    // Regional double/half-time stretches against the dominant period.
    for _ in 0..8 {
        let n = beats.len();
        if n < 16 {
            break;
        }
        let ibis: Vec<f64> = beats.windows(2).map(|w| w[1].time - w[0].time).collect();
        let dominant = median(&ibis);
        let local = |i: usize| -> f64 {
            let lo = i.saturating_sub(3);
            let hi = (i + 3).min(ibis.len());
            median(&ibis[lo..hi])
        };
        let ratio: Vec<f64> = (0..ibis.len()).map(|i| local(i) / dominant).collect();
        let run = |pred: &dyn Fn(f64) -> bool, min_len: usize| -> Option<(usize, usize)> {
            let mut start = None;
            for (i, &r) in ratio
                .iter()
                .enumerate()
                .chain(std::iter::once((ratio.len(), &1.0)))
            {
                match (pred(r) && i < ratio.len(), start) {
                    (true, None) => start = Some(i),
                    (false, Some(s)) if i - s >= min_len => return Some((s, i)),
                    (false, Some(_)) => start = None,
                    _ => {}
                }
            }
            None
        };
        if let Some((s, e)) = run(&|r| (0.4..0.62).contains(&r), 6) {
            beats = decimate_range(&beats, s, (e + 1).min(n));
            continue;
        }
        if let Some((s, e)) = run(&|r| (1.65..2.4).contains(&r), 3) {
            let mut out: Vec<GridBeat> = beats[..=s].to_vec();
            for i in s..e.min(n - 1) {
                let mid = 0.5 * (beats[i].time + beats[i + 1].time);
                out.push(GridBeat {
                    time: mid,
                    downbeat: None,
                    strength: 0.0,
                });
                out.push(beats[i + 1]);
            }
            out.extend_from_slice(&beats[(e + 1).min(n)..]);
            beats = out;
            continue;
        }
        break;
    }
    beats
}

/// Turns *Beat This!* beats and downbeat activations into a grid with tempo
/// map, meter and first downbeat (plan D39/D55).
pub fn derive_grid(
    logits: &FrameLogits,
    events: &BeatEvents,
    duration_sec: f64,
) -> Result<GridAnalysis> {
    let times = if events.beats_refined.len() == events.beats.len() {
        &events.beats_refined
    } else {
        &events.beats
    };
    if times.len() < 8 {
        return Err(Error::CorruptFile(
            "the model found no steady beat in this audio".into(),
        ));
    }
    let beats = normalise_metrical_level(regularise(times, logits));
    let n = beats.len();
    if n < 8 {
        return Err(Error::CorruptFile(
            "the model found no steady beat in this audio".into(),
        ));
    }

    // Meter + bar phase from the downbeat activations (3/4 or 4/4, as the
    // upstream DBN; 4/4 unless 3/4 is clearly better).
    let (phase4, score4) = best_phase(&beats, 4);
    let (phase3, score3) = best_phase(&beats, 3);
    let (per_bar, phase, meter_score) = if score3 > score4 + TRIPLE_METER_MARGIN {
        (3usize, phase3, score3)
    } else {
        (4usize, phase4, score4)
    };

    // Bars: bar k starts at beat index `phase + k·per_bar`.
    let bar_count = (n - phase) / per_bar;
    let bar_bpm: Vec<f64> = (0..bar_count)
        .map(|k| {
            let i = phase + k * per_bar;
            let j = (i + per_bar).min(n - 1);
            let span = beats[j].time - beats[i].time;
            if span > 0.0 && j > i {
                60.0 * (j - i) as f64 / span
            } else {
                0.0
            }
        })
        .collect();

    // Tempo segmentation over smoothed bar tempi.
    let smoothed: Vec<f64> = (0..bar_count)
        .map(|k| {
            let lo = k.saturating_sub(1);
            let hi = (k + 2).min(bar_count);
            median(&bar_bpm[lo..hi])
        })
        .collect();
    let mut bounds: Vec<usize> = vec![0];
    if bar_count >= 2 * MIN_SEGMENT_BARS {
        let mut seg_start = 0usize;
        let mut k = 1;
        while k + 1 < bar_count {
            let reference = median(&smoothed[seg_start..k]);
            let deviation = |x: f64| {
                if reference > 0.0 {
                    (x - reference) / reference
                } else {
                    0.0
                }
            };
            let (d1, d2) = (deviation(smoothed[k]), deviation(smoothed[k + 1]));
            if d1.abs() > SEGMENT_TEMPO_TOLERANCE
                && d2.abs() > SEGMENT_TEMPO_TOLERANCE
                && d1.signum() == d2.signum()
                && k - seg_start >= MIN_SEGMENT_BARS
                && bar_count - k >= MIN_SEGMENT_BARS
            {
                bounds.push(k);
                seg_start = k;
                k += MIN_SEGMENT_BARS;
                continue;
            }
            k += 1;
        }
    }

    // Beat range of segment `s` under `bounds` (segment 0 includes the
    // pickup beats, the last one the trailing beats).
    let segment_points = |bounds: &[usize], s: usize| -> Vec<(f64, f64)> {
        let start_bar = bounds[s];
        let end_bar = bounds.get(s + 1).copied().unwrap_or(bar_count);
        let first_beat = if s == 0 {
            0
        } else {
            phase + start_bar * per_bar
        };
        let last_beat = if s + 1 == bounds.len() {
            n - 1
        } else {
            (phase + end_bar * per_bar).min(n - 1)
        };
        (first_beat..=last_beat)
            .filter(|&i| beats[i].downbeat.is_some())
            .map(|i| (i as f64, beats[i].time))
            .collect()
    };
    let rss = |points: &[(f64, f64)]| -> f64 {
        // Plain least squares: the robust fit would discard the beats of a
        // misplaced boundary as outliers and reward it.
        fit_line(points).map_or(f64::INFINITY, |(_, _, rms)| rms * rms * points.len() as f64)
    };
    // Each change sits on the bar line that explains both neighbours best
    // (smoothing blurs it by up to a bar).
    for s in 1..bounds.len() {
        let lo = bounds[s - 1] + MIN_SEGMENT_BARS;
        let hi = bounds
            .get(s + 1)
            .copied()
            .unwrap_or(bar_count)
            .saturating_sub(MIN_SEGMENT_BARS);
        let current = bounds[s];
        let mut best = (f64::INFINITY, current);
        for candidate in current.saturating_sub(2)..=current + 2 {
            if candidate < lo || candidate > hi {
                continue;
            }
            let mut trial = bounds.clone();
            trial[s] = candidate;
            let cost = rss(&segment_points(&trial, s - 1)) + rss(&segment_points(&trial, s));
            if cost < best.0 {
                best = (cost, candidate);
            }
        }
        bounds[s] = best.1;
    }

    // Constant fit per segment; neighbours with (nearly) the same tempo merge
    // and are refitted together.
    struct SegFit {
        start_bar: usize,
        period: f64,
        intercept: f64,
        rms: f64,
        points: usize,
    }
    let merged: Vec<SegFit> = loop {
        let mut fits: Vec<SegFit> = Vec::new();
        for s in 0..bounds.len() {
            let points = segment_points(&bounds, s);
            let Some((slope, intercept, rms)) = fit_line_robust(&points) else {
                continue;
            };
            if slope <= 0.0 || !slope.is_finite() {
                continue;
            }
            let (period, intercept) = snap_fit(&points, slope, intercept, rms);
            fits.push(SegFit {
                start_bar: bounds[s],
                period,
                intercept,
                rms,
                points: points.len(),
            });
        }
        let redundant = fits.windows(2).position(|w| {
            ((w[1].period - w[0].period) / w[0].period).abs() <= SEGMENT_TEMPO_TOLERANCE * 0.5
        });
        match redundant {
            Some(i) if fits.len() == bounds.len() => {
                bounds.remove(i + 1);
            }
            _ => break fits,
        }
    };
    let Some(first) = merged.first() else {
        return Err(Error::CorruptFile(
            "no consistent beat grid could be fitted".into(),
        ));
    };

    // First downbeat: earliest bar line of segment 0 inside the audio.
    let bar0 = first.intercept + phase as f64 * first.period;
    let bar_sec0 = first.period * per_bar as f64;
    let mut shift_bars = 0usize;
    let mut first_downbeat = bar0;
    while first_downbeat - bar_sec0 >= -0.045 {
        first_downbeat -= bar_sec0;
        shift_bars += 1;
    }
    while first_downbeat < -0.045 {
        first_downbeat += bar_sec0;
        shift_bars = shift_bars.saturating_sub(1);
    }
    if first_downbeat < 0.0 {
        first_downbeat = 0.0;
    }

    let mut tempo_segments: Vec<TempoSegment> = Vec::new();
    if merged.len() > 1 {
        for (i, fit) in merged.iter().enumerate() {
            let beat_index = (phase + fit.start_bar * per_bar) as f64;
            let start_sec = if i == 0 {
                first_downbeat
            } else {
                fit.intercept + beat_index * fit.period
            };
            tempo_segments.push(TempoSegment {
                start_bar: if i == 0 {
                    0
                } else {
                    (fit.start_bar + shift_bars) as u32
                },
                bpm: 60.0 / fit.period,
                start_sec,
            });
        }
    }

    let bpm = 60.0 / first.period;
    let duration_ok = duration_sec > 0.0;
    let strengths: Vec<f64> = beats
        .iter()
        .filter(|b| b.downbeat.is_some())
        .map(|b| b.strength)
        .collect();
    let mean_strength = strengths.iter().sum::<f64>() / strengths.len().max(1) as f64;
    let worst_rms_ratio = merged
        .iter()
        .map(|f| f.rms / f.period)
        .fold(0.0f64, f64::max);
    let fit_quality = (-worst_rms_ratio * 10.0).exp().clamp(0.0, 1.0);
    let meter_quality = (0.45 + meter_score.max(0.0)).clamp(0.0, 1.0);
    let coverage = if duration_ok {
        (merged.iter().map(|f| f.points).sum::<usize>() as f64 * first.period / duration_sec)
            .clamp(0.0, 1.0)
    } else {
        1.0
    };
    let confidence =
        (0.45 * mean_strength + 0.30 * fit_quality + 0.15 * meter_quality + 0.10 * coverage)
            .clamp(0.0, 1.0);
    let ibi_dev: Vec<f64> = beats
        .windows(2)
        .filter(|w| w[0].downbeat.is_some() && w[1].downbeat.is_some())
        .map(|w| {
            let ibi = w[1].time - w[0].time;
            let period = merged
                .iter()
                .rev()
                .find(|f| f.intercept <= w[0].time)
                .map_or(first.period, |f| f.period);
            ((ibi - period) / period).abs()
        })
        .collect();
    let tempo_stability = (1.0 - median(&ibi_dev) * 4.0).clamp(0.0, 1.0);

    let mut bpm_candidates = vec![BpmCandidate {
        bpm,
        score: confidence,
    }];
    for (factor, weight) in [(2.0, 0.5), (0.5, 0.4)] {
        let candidate = bpm * factor;
        if (40.0..=260.0).contains(&candidate) {
            bpm_candidates.push(BpmCandidate {
                bpm: candidate,
                score: confidence * weight,
            });
        }
    }

    Ok(GridAnalysis {
        bpm,
        beats_per_bar: per_bar as u32,
        beat_unit: 4,
        first_downbeat_sec: first_downbeat,
        confidence,
        bpm_candidates,
        tempo_stability,
        tempo_segments,
        method: AnalysisMethod::Dsp,
    })
}

/// Full ML grid analysis given a model callback (see [`predict_chunked`]).
///
/// `samples` must be 22 050 Hz mono (the app's analysis buffer).
pub fn analyze_grid_with_model(
    samples: &[f32],
    sample_rate: u32,
    method: AnalysisMethod,
    model: &mut ChunkModel<'_>,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(AnalysisProgress),
) -> Result<GridAnalysis> {
    if sample_rate != SAMPLE_RATE {
        return Err(Error::InvalidArgument(format!(
            "Beat This! expects {SAMPLE_RATE} Hz, got {sample_rate} Hz"
        )));
    }
    on_progress(AnalysisProgress {
        stage: AnalysisStage::ComputingFeatures,
        percent: 2,
    });
    let spect = LogMelFrontend::new().compute(samples, cancel)?;
    on_progress(AnalysisProgress {
        stage: AnalysisStage::TrackingBeats,
        percent: 10,
    });
    let logits = predict_chunked(&spect, model, cancel, on_progress)?;
    check_cancelled(cancel)?;
    on_progress(AnalysisProgress {
        stage: AnalysisStage::FittingGrid,
        percent: 92,
    });
    let events = pick_peaks(&logits);
    let duration = samples.len() as f64 / f64::from(sample_rate);
    let mut analysis = derive_grid(&logits, &events, duration)?;
    // The model localises beats on a 20-ms frame grid; the same RMS-attack
    // alignment as the DSP path (±40 ms) pins the phase to the audio.
    super::refine_grid_phases(samples, sample_rate, &mut analysis);
    analysis.method = method;
    on_progress(AnalysisProgress {
        stage: AnalysisStage::DetectingMeter,
        percent: 100,
    });
    Ok(analysis)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slaney_scale_round_trips_and_is_linear_below_1khz() {
        for hz in [30.0, 200.0, 999.0, 1000.0, 4000.0, 11_000.0] {
            let back = slaney_mel_to_hz(slaney_hz_to_mel(hz));
            assert!((back - hz).abs() < 1e-6, "{hz} → {back}");
        }
        assert!((slaney_hz_to_mel(500.0) - 7.5).abs() < 1e-12);
        assert!((slaney_hz_to_mel(1000.0) - 15.0).abs() < 1e-12);
    }

    #[test]
    fn frontend_shape_and_filters_match_torchaudio_layout() {
        let fe = LogMelFrontend::new();
        assert_eq!(fe.filters.len(), N_MELS);
        // 12 s → 601 frames (upstream fixture shape [1, 601, 128]).
        assert_eq!(LogMelFrontend::frame_count(12 * SAMPLE_RATE as usize), 601);
        assert_eq!(LogMelFrontend::frame_count(6 * SAMPLE_RATE as usize), 301);
        // Every filter is non-empty and the bank covers 30 Hz…11 kHz.
        assert!(fe.filters.iter().all(|f| !f.weights.is_empty()));
        let bin_hz = f64::from(SAMPLE_RATE) / N_FFT as f64;
        assert!(fe.filters[0].first_bin as f64 * bin_hz <= 60.0);
        let last = fe.filters.last().unwrap();
        assert!(((last.first_bin + last.weights.len()) as f64 * bin_hz) <= 11_100.0);
        // Peak weights never exceed 1 (no Slaney area normalisation).
        for f in &fe.filters {
            assert!(f.weights.iter().all(|w| *w <= 1.0 + 1e-6));
        }
    }

    #[test]
    fn frontend_of_silence_is_zero_and_sine_lands_in_its_band() {
        let fe = LogMelFrontend::new();
        let cancel = AtomicBool::new(false);
        let silence = vec![0.0f32; SAMPLE_RATE as usize];
        let spect = fe.compute(&silence, &cancel).unwrap();
        assert_eq!(spect.len(), 51 * N_MELS);
        assert!(spect.iter().all(|v| *v == 0.0));

        let sine: Vec<f32> = (0..SAMPLE_RATE as usize)
            .map(|i| {
                (2.0 * std::f64::consts::PI * 1000.0 * i as f64 / f64::from(SAMPLE_RATE)).sin()
                    as f32
            })
            .collect();
        let spect = fe.compute(&sine, &cancel).unwrap();
        let row = &spect[25 * N_MELS..26 * N_MELS];
        let (band, _) = row
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.partial_cmp(b.1).unwrap())
            .unwrap();
        let lo = slaney_mel_to_hz(
            slaney_hz_to_mel(F_MIN)
                + (slaney_hz_to_mel(F_MAX) - slaney_hz_to_mel(F_MIN)) * band as f64
                    / (N_MELS + 1) as f64,
        );
        let hi = slaney_mel_to_hz(
            slaney_hz_to_mel(F_MIN)
                + (slaney_hz_to_mel(F_MAX) - slaney_hz_to_mel(F_MIN)) * (band + 2) as f64
                    / (N_MELS + 1) as f64,
        );
        assert!(lo <= 1000.0 && 1000.0 <= hi, "band {band}: {lo}..{hi}");
        // Magnitude scaling: a unit sine gives |X| ≈ n_fft/4 at its bin, i.e.
        // 8 after the 1/sqrt(1024) normalisation → log1p(1000·~8·w) ≈ 8–9.
        assert!(row[band] > 7.0 && row[band] < 10.0, "{}", row[band]);
    }

    /// Signal of `tools/ml/make_frontend_fixture.py` (same f64 math, cast to f32).
    fn fixture_signal() -> Vec<f32> {
        let n = (f64::from(SAMPLE_RATE) * 2.0) as usize;
        (0..n)
            .map(|i| {
                let t = i as f64 / f64::from(SAMPLE_RATE);
                let tau = 2.0 * std::f64::consts::PI;
                let mut v = 0.4 * (tau * 220.0 * t).sin();
                v += 0.25 * (tau * 3150.5 * t).sin() * (0.5 + 0.5 * (tau * 1.5 * t).sin());
                let tc = t % 0.5;
                v += 0.6 * (tau * 110.0 * tc).sin() * (-tc * 40.0).exp();
                v as f32
            })
            .collect()
    }

    #[test]
    fn frontend_matches_torchaudio_reference() {
        #[derive(serde::Deserialize)]
        struct Reference {
            frame_count: usize,
            frames: Vec<usize>,
            rows: Vec<Vec<f32>>,
        }
        let text = include_str!("../../tests/fixtures/beat_this/frontend_reference.json");
        let reference: Reference = serde_json::from_str(text).unwrap();
        let cancel = AtomicBool::new(false);
        let spect = LogMelFrontend::new()
            .compute(&fixture_signal(), &cancel)
            .unwrap();
        assert_eq!(spect.len(), reference.frame_count * N_MELS);
        let mut worst = 0.0f32;
        for (frame, row) in reference.frames.iter().zip(&reference.rows) {
            for (band, expected) in row.iter().enumerate() {
                let got = spect[frame * N_MELS + band];
                worst = worst.max((got - expected).abs());
            }
        }
        // Values span 0…~9; measured 1.8e-4 (float32 FFT order differences,
        // fixture rounded to 5 decimals) – the model tolerates ~1e-2.
        assert!(worst < 5e-4, "max abs difference {worst}");
    }

    #[test]
    fn frontend_handles_tiny_buffers_and_cancel() {
        let fe = LogMelFrontend::new();
        let cancel = AtomicBool::new(false);
        let spect = fe.compute(&[0.5, -0.5, 0.25], &cancel).unwrap();
        assert_eq!(spect.len(), N_MELS);
        assert!(fe.compute(&[], &cancel).is_err());
        cancel.store(true, Ordering::Relaxed);
        assert!(matches!(
            fe.compute(&[0.0; 1000], &cancel),
            Err(Error::Cancelled)
        ));
    }

    #[test]
    fn chunk_starts_match_upstream_split_piece() {
        // Shorter than one chunk: a single chunk starting at −border.
        assert_eq!(chunk_starts(601, 1500, 6), vec![-6]);
        assert_eq!(chunk_starts(1488, 1500, 6), vec![-6]);
        // np.arange(-6, 3994, 1488) = [-6, 1482, 2970], last → 4000 − 1494.
        assert_eq!(chunk_starts(4000, 1500, 6), vec![-6, 1482, 2506]);
        assert_eq!(chunk_starts(1489, 1500, 6), vec![-6, -5]);
        assert_eq!(chunk_starts(1490, 1500, 6), vec![-6, -4]);
    }

    #[test]
    fn chunked_prediction_covers_every_frame_once_keep_first() {
        // A model that echoes the first mel bin as logits: the aggregate must
        // reproduce the input exactly (borders discarded, overlaps resolved).
        let frames = 4321usize;
        let mut spect = vec![0.0f32; frames * N_MELS];
        for t in 0..frames {
            spect[t * N_MELS] = t as f32;
        }
        let mut calls = Vec::new();
        let mut model = |chunk: &[f32], rows: usize| -> Result<(Vec<f32>, Vec<f32>)> {
            calls.push(rows);
            let b: Vec<f32> = (0..rows).map(|r| chunk[r * N_MELS]).collect();
            Ok((b.clone(), b))
        };
        let cancel = AtomicBool::new(false);
        let out = predict_chunked(&spect, &mut model, &cancel, &mut |_| {}).unwrap();
        assert!(calls.iter().all(|&r| r == CHUNK_FRAMES));
        for (t, v) in out.beat.iter().enumerate() {
            assert_eq!(*v, t as f32, "frame {t}");
        }
        // Short piece: one chunk of frames + 2·border rows.
        let short = vec![0.0f32; 100 * N_MELS];
        let mut rows_seen = 0;
        let mut model = |_: &[f32], rows: usize| -> Result<(Vec<f32>, Vec<f32>)> {
            rows_seen = rows;
            Ok((vec![1.0; rows], vec![2.0; rows]))
        };
        let out = predict_chunked(&short, &mut model, &cancel, &mut |_| {}).unwrap();
        assert_eq!(rows_seen, 112);
        assert!(out.beat.iter().all(|v| *v == 1.0));
        assert!(out.downbeat.iter().all(|v| *v == 2.0));
    }

    #[test]
    fn chunked_prediction_rejects_wrong_output_length() {
        let spect = vec![0.0f32; 50 * N_MELS];
        let mut model = |_: &[f32], _rows: usize| -> Result<(Vec<f32>, Vec<f32>)> {
            Ok((vec![0.0; 3], vec![0.0; 3]))
        };
        let cancel = AtomicBool::new(false);
        assert!(matches!(
            predict_chunked(&spect, &mut model, &cancel, &mut |_| {}),
            Err(Error::Inference(_))
        ));
    }

    /// Synthetic logits: Gaussian bumps (σ ≈ 1 frame) at beat times, higher
    /// downbeat logits every `per_bar` beats starting at beat `phase`.
    fn synthetic_logits(
        beat_times: &[f64],
        per_bar: usize,
        phase: usize,
        duration: f64,
    ) -> FrameLogits {
        let frames = (duration * FPS) as usize + 1;
        let mut beat = vec![-6.0f32; frames];
        let mut downbeat = vec![-6.0f32; frames];
        for (i, &t) in beat_times.iter().enumerate() {
            let center = t * FPS;
            let lo = (center - 4.0).max(0.0) as usize;
            let hi = ((center + 4.0) as usize).min(frames - 1);
            for (f, slot) in beat.iter_mut().enumerate().take(hi + 1).skip(lo) {
                let d = f as f64 - center;
                let v = (-6.0 + 12.0 * (-d * d / 2.0).exp()) as f32;
                *slot = slot.max(v);
                if i % per_bar == phase {
                    downbeat[f] = downbeat[f].max(v);
                }
            }
        }
        FrameLogits { beat, downbeat }
    }

    fn grid_from_times(times: &[f64], per_bar: usize, phase: usize, duration: f64) -> GridAnalysis {
        let logits = synthetic_logits(times, per_bar, phase, duration);
        let events = pick_peaks(&logits);
        derive_grid(&logits, &events, duration).unwrap()
    }

    #[test]
    fn peak_picking_follows_minimal_postprocessor() {
        let mut beat = vec![-5.0f32; 200];
        beat[50] = 3.0;
        beat[52] = 2.0; // within ±3 of a higher peak → suppressed
        beat[100] = 2.0;
        beat[101] = 2.0; // adjacent equal peaks → averaged to 100.5
        beat[150] = -0.5; // below logit 0 → no beat
        let mut downbeat = vec![-5.0f32; 200];
        downbeat[102] = 4.0; // snapped to the nearest beat (100.5)
        let events = pick_peaks(&FrameLogits { beat, downbeat });
        assert_eq!(events.beats, vec![1.0, 100.5 / FPS]);
        assert_eq!(events.downbeats, vec![100.5 / FPS]);
        assert_eq!(events.beats_refined.len(), 2);
    }

    #[test]
    fn subframe_refinement_recovers_offset_peaks() {
        let times: Vec<f64> = (0..40).map(|i| 0.5 + i as f64 * 0.5 + 0.007).collect();
        let logits = synthetic_logits(&times, 4, 0, 21.0);
        let events = pick_peaks(&logits);
        for (r, t) in events.beats_refined.iter().zip(&times) {
            assert!((r - t).abs() < 0.004, "{r} vs {t}");
        }
    }

    #[test]
    fn constant_grid_from_beats() {
        // 92 BPM, first beat 0.31 s, downbeat on the 3rd tracked beat.
        let period = 60.0 / 92.0;
        let times: Vec<f64> = (0..120).map(|i| 0.31 + i as f64 * period).collect();
        let g = grid_from_times(&times, 4, 2, 80.0);
        assert!((g.bpm - 92.0).abs() < 0.01, "{}", g.bpm);
        assert_eq!(g.beats_per_bar, 4);
        let expected = 0.31 + 2.0 * period;
        assert!(
            (g.first_downbeat_sec - expected).abs() < 0.01,
            "{} vs {expected}",
            g.first_downbeat_sec
        );
        assert!(g.tempo_segments.is_empty());
        assert!(g.confidence > 0.6, "{}", g.confidence);
        assert_eq!(g.bpm_candidates[0].bpm, g.bpm);
    }

    #[test]
    fn three_four_meter_and_downbeat_at_zero() {
        let period = 60.0 / 120.0;
        let times: Vec<f64> = (0..90).map(|i| 0.01 + i as f64 * period).collect();
        let g = grid_from_times(&times, 3, 0, 46.0);
        assert_eq!(g.beats_per_bar, 3);
        assert!(g.first_downbeat_sec < 0.03, "{}", g.first_downbeat_sec);
        assert!((g.bpm - 120.0).abs() < 0.01);
    }

    #[test]
    fn first_downbeat_is_earliest_bar_line_inside_audio() {
        // Tracked beats start late (silent intro), but bar lines continue
        // backwards: the grid starts at the earliest downbeat ≥ 0.
        let period = 0.5;
        let times: Vec<f64> = (0..80).map(|i| 4.25 + i as f64 * period).collect();
        let g = grid_from_times(&times, 4, 0, 46.0);
        assert!(
            (g.first_downbeat_sec - 0.25).abs() < 0.01,
            "{}",
            g.first_downbeat_sec
        );
    }

    #[test]
    fn tempo_change_becomes_segments_at_bar_lines() {
        // 4 bars at 102 BPM, then 30 bars at 86 BPM (like the user's "dizzy").
        let mut times = Vec::new();
        let mut t = 0.65;
        for _ in 0..16 {
            times.push(t);
            t += 60.0 / 102.0;
        }
        let change = t;
        for _ in 0..120 {
            times.push(t);
            t += 60.0 / 86.0;
        }
        let g = grid_from_times(&times, 4, 0, t + 1.0);
        assert_eq!(g.tempo_segments.len(), 2, "{:?}", g.tempo_segments);
        let (a, b) = (&g.tempo_segments[0], &g.tempo_segments[1]);
        assert!((a.bpm - 102.0).abs() < 0.3, "{}", a.bpm);
        assert!((b.bpm - 86.0).abs() < 0.3, "{}", b.bpm);
        assert_eq!(a.start_bar, 0);
        assert_eq!(b.start_bar, 4);
        assert!((a.start_sec - 0.65).abs() < 0.01);
        assert!(
            (b.start_sec - change).abs() < 0.01,
            "{} vs {change}",
            b.start_sec
        );
        assert_eq!(g.bpm, a.bpm);
        assert_eq!(g.first_downbeat_sec, a.start_sec);
    }

    #[test]
    fn gaps_and_spurious_beats_keep_the_bar_phase() {
        let period = 0.5;
        let mut times: Vec<f64> = (0..100).map(|i| 0.2 + i as f64 * period).collect();
        // Silent break: beats 40–47 missing; one spurious off-beat.
        times.retain(|t| !(20.1..24.1).contains(t));
        times.push(30.45);
        times.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let logits = synthetic_logits(&times, 4, 0, 51.0);
        // Re-mark downbeats on the original 4-beat lattice (index-independent).
        let mut downbeat = vec![-6.0f32; logits.beat.len()];
        for k in 0..25 {
            let f = ((0.2 + k as f64 * 4.0 * period) * FPS).round() as usize;
            if (20.1..24.1).contains(&(f as f64 / FPS)) {
                continue;
            }
            downbeat[f] = 6.0;
        }
        let logits = FrameLogits {
            beat: logits.beat,
            downbeat,
        };
        let events = pick_peaks(&logits);
        let g = derive_grid(&logits, &events, 51.0).unwrap();
        assert!((g.bpm - 120.0).abs() < 0.05, "{}", g.bpm);
        assert!(
            (g.first_downbeat_sec - 0.2).abs() < 0.01,
            "{}",
            g.first_downbeat_sec
        );
        assert!(g.tempo_segments.is_empty(), "{:?}", g.tempo_segments);
    }

    #[test]
    fn too_few_beats_is_an_error() {
        let logits = synthetic_logits(&[0.5, 1.0, 1.5], 4, 0, 3.0);
        let events = pick_peaks(&logits);
        assert!(derive_grid(&logits, &events, 3.0).is_err());
    }

    #[test]
    fn cache_names_are_separated_per_method() {
        let dsp = grid_cache_file_name("blake3:abc", AnalysisMethod::Dsp);
        let small = grid_cache_file_name("blake3:abc", AnalysisMethod::Small0);
        let fin = grid_cache_file_name("blake3:abc", AnalysisMethod::Final0);
        assert_eq!(dsp, super::super::analysis_cache_file_name("blake3:abc"));
        assert_eq!(small, format!("abc-ml-small0-v{ML_ALGO_VERSION}.json"));
        assert_eq!(fin, format!("abc-ml-final0-v{ML_ALGO_VERSION}.json"));
        assert!(dsp != small && small != fin && dsp != fin);
    }

    #[test]
    fn model_catalogue_is_pinned_and_consistent() {
        for v in MlModelVariant::ALL {
            let info = v.info();
            assert_eq!(info.variant, v);
            assert_eq!(info.sha256.len(), 64);
            assert!(
                info.sha256
                    .chars()
                    .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
            );
            assert!(info.url.starts_with("https://huggingface.co/"));
            assert!(info.url.contains(MODEL_REPO_COMMIT));
            assert!(info.url.ends_with(info.file_name));
        }
        assert!(MlModelVariant::Small0.info().bytes < MlModelVariant::Final0.info().bytes);
        assert_eq!(
            serde_json::to_string(&MlModelVariant::Final0).unwrap(),
            "\"final0\""
        );
        assert_eq!(
            serde_json::to_string(&AnalysisMethod::Dsp).unwrap(),
            "\"dsp\""
        );
    }

    #[test]
    fn analyze_with_model_rejects_wrong_rate_and_reports_method() {
        let cancel = AtomicBool::new(false);
        let mut model = |_: &[f32], rows: usize| -> Result<(Vec<f32>, Vec<f32>)> {
            Ok((vec![0.0; rows], vec![0.0; rows]))
        };
        assert!(
            analyze_grid_with_model(
                &[0.0; 100],
                44_100,
                AnalysisMethod::Small0,
                &mut model,
                &cancel,
                &mut |_| {}
            )
            .is_err()
        );
        // A fake model emitting a 120 BPM pulse yields a 120 BPM grid tagged
        // with the requested method.
        let samples = vec![0.0f32; 20 * SAMPLE_RATE as usize];
        let mut model = |_: &[f32], rows: usize| -> Result<(Vec<f32>, Vec<f32>)> {
            // 20 s = 1001 frames: one chunk starting at −border.
            let base = -(BORDER_FRAMES as isize);
            let mut b = vec![-6.0f32; rows];
            let mut d = vec![-6.0f32; rows];
            for (r, slot) in b.iter_mut().enumerate() {
                let frame = base + r as isize;
                if frame >= 0 && frame % 25 == 10 {
                    *slot = 5.0;
                    if (frame / 25) % 4 == 0 {
                        d[r] = 5.0;
                    }
                }
            }
            Ok((b, d))
        };
        let g = analyze_grid_with_model(
            &samples,
            SAMPLE_RATE,
            AnalysisMethod::Final0,
            &mut model,
            &cancel,
            &mut |_| {},
        )
        .unwrap();
        assert_eq!(g.method, AnalysisMethod::Final0);
        assert!((g.bpm - 120.0).abs() < 0.01, "{}", g.bpm);
        assert!(
            (g.first_downbeat_sec - 0.2).abs() < 0.01,
            "{}",
            g.first_downbeat_sec
        );
    }
}
