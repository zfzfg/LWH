//! Multi-resolution waveform peak pyramid (min/max + RMS per bucket).
//!
//! Level 0 uses 128 frames per bucket; each subsequent level doubles the bucket
//! size until at most 2048 buckets remain. Values are stored quantized as `i16`
//! (`32767` = full scale `1.0`) for compact binary IPC transfer.

use serde::{Deserialize, Serialize};

use crate::{Error, Result};

/// Frames per bucket at the finest pyramid level (level 0).
pub const LEVEL0_FRAMES_PER_BUCKET: usize = 128;
/// Stop building coarser levels once a level has at most this many buckets.
pub const MAX_TOP_LEVEL_BUCKETS: usize = 2048;

const QUANT_SCALE: f32 = 32_767.0;

/// Single waveform bucket holding quantized minimum, maximum and RMS amplitude.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PeakBucket {
    /// Minimum sample amplitude in the bucket (`-32767..=32767`).
    pub min: i16,
    /// Maximum sample amplitude in the bucket (`-32767..=32767`).
    pub max: i16,
    /// Root-mean-square amplitude in the bucket (`0..=32767`).
    pub rms: i16,
}

/// One resolution level of a [`PeakPyramid`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PeakLevel {
    /// 0-based level index (0 = finest).
    pub level: u32,
    /// Number of source frames summarized by each bucket.
    pub frames_per_bucket: u32,
    /// Buckets covering the full track duration.
    pub buckets: Vec<PeakBucket>,
}

/// Serializable metadata of a [`PeakLevel`] (sent over IPC).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PeakLevelInfo {
    /// 0-based level index.
    pub level: u32,
    /// Source frames per bucket.
    pub frames_per_bucket: u32,
    /// Number of buckets in this level.
    pub bucket_count: u32,
}

/// Serializable overview of all levels in a [`PeakPyramid`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PeakPyramidInfo {
    /// Original audio sample rate in Hz.
    pub sample_rate: u32,
    /// Total frame count of the decoded audio.
    pub total_frames: u32,
    /// Available resolution levels from finest (0) to coarsest.
    pub levels: Vec<PeakLevelInfo>,
}

/// Multi-resolution waveform peak pyramid.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PeakPyramid {
    /// Sample rate of the source audio in Hz.
    pub sample_rate: u32,
    /// Total frames in the source audio.
    pub total_frames: u32,
    /// Levels from level 0 (128 frames/bucket) upwards.
    pub levels: Vec<PeakLevel>,
}

fn quantize_signed(value: f32) -> i16 {
    if !value.is_finite() {
        return 0;
    }
    (value.clamp(-1.0, 1.0) * QUANT_SCALE).round() as i16
}

fn quantize_rms(value: f32) -> i16 {
    if !value.is_finite() {
        return 0;
    }
    (value.clamp(0.0, 1.0) * QUANT_SCALE).round() as i16
}

impl PeakLevel {
    /// Serializes all buckets as tightly packed little-endian `i16` triples
    /// `[min, max, rms]` (6 bytes per bucket).
    pub fn to_le_bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.buckets.len() * 6);
        for bucket in &self.buckets {
            out.extend_from_slice(&bucket.min.to_le_bytes());
            out.extend_from_slice(&bucket.max.to_le_bytes());
            out.extend_from_slice(&bucket.rms.to_le_bytes());
        }
        out
    }

    /// Parses packed little-endian `i16` triples back into [`PeakBucket`]s.
    pub fn from_le_bytes(bytes: &[u8]) -> Result<Vec<PeakBucket>> {
        if !bytes.len().is_multiple_of(6) {
            return Err(Error::InvalidArgument(format!(
                "peak byte length {} is not a multiple of 6",
                bytes.len()
            )));
        }
        let mut buckets = Vec::with_capacity(bytes.len() / 6);
        let (chunks, _) = bytes.as_chunks::<6>();
        for chunk in chunks {
            let min = i16::from_le_bytes([chunk[0], chunk[1]]);
            let max = i16::from_le_bytes([chunk[2], chunk[3]]);
            let rms = i16::from_le_bytes([chunk[4], chunk[5]]);
            buckets.push(PeakBucket { min, max, rms });
        }
        Ok(buckets)
    }
}

impl PeakPyramid {
    /// Builds a peak pyramid from interleaved `f32` audio samples.
    pub fn from_interleaved(samples: &[f32], channels: u16, sample_rate: u32) -> Result<Self> {
        let ch = usize::from(channels);
        if ch == 0 {
            return Err(Error::InvalidArgument("channels must be > 0".into()));
        }
        if !samples.len().is_multiple_of(ch) {
            return Err(Error::InvalidArgument(
                "sample count is not a multiple of channel count".into(),
            ));
        }

        let total_frames = samples.len() / ch;
        let total_frames_u32 = u32::try_from(total_frames)
            .map_err(|_| Error::InvalidArgument("audio frame count overflows u32".into()))?;

        let chunk_samples = LEVEL0_FRAMES_PER_BUCKET * ch;
        let mut level0_buckets =
            Vec::with_capacity(total_frames.div_ceil(LEVEL0_FRAMES_PER_BUCKET));

        for chunk in samples.chunks(chunk_samples) {
            let mut min = f32::INFINITY;
            let mut max = f32::NEG_INFINITY;
            let mut sum_sq = 0.0f64;
            for &s in chunk {
                if s.is_finite() {
                    min = min.min(s);
                    max = max.max(s);
                    let v = f64::from(s);
                    sum_sq += v * v;
                }
            }
            let (min_q, max_q, rms_q) = if min.is_finite() && max.is_finite() {
                let rms = (sum_sq / chunk.len() as f64).sqrt() as f32;
                (
                    quantize_signed(min),
                    quantize_signed(max),
                    quantize_rms(rms),
                )
            } else {
                (0, 0, 0)
            };
            level0_buckets.push(PeakBucket {
                min: min_q,
                max: max_q,
                rms: rms_q,
            });
        }

        let mut levels = Vec::new();
        levels.push(PeakLevel {
            level: 0,
            frames_per_bucket: LEVEL0_FRAMES_PER_BUCKET as u32,
            buckets: level0_buckets,
        });

        while let Some(prev) = levels.last() {
            if prev.buckets.len() <= MAX_TOP_LEVEL_BUCKETS {
                break;
            }
            let next_level_idx = prev.level + 1;
            let next_frames = prev.frames_per_bucket.saturating_mul(2);
            let mut next_buckets = Vec::with_capacity(prev.buckets.len().div_ceil(2));
            for pair in prev.buckets.chunks(2) {
                let merged = match pair {
                    [a, b] => {
                        let rms = (((f64::from(a.rms).powi(2) + f64::from(b.rms).powi(2)) * 0.5)
                            .sqrt())
                        .round()
                        .clamp(0.0, f64::from(i16::MAX)) as i16;
                        PeakBucket {
                            min: a.min.min(b.min),
                            max: a.max.max(b.max),
                            rms,
                        }
                    }
                    [a] => *a,
                    _ => unreachable!("chunks(2) yields 1 or 2 items"),
                };
                next_buckets.push(merged);
            }
            levels.push(PeakLevel {
                level: next_level_idx,
                frames_per_bucket: next_frames,
                buckets: next_buckets,
            });
        }

        Ok(Self {
            sample_rate,
            total_frames: total_frames_u32,
            levels,
        })
    }

    /// Returns serializable metadata describing every level in the pyramid.
    pub fn info(&self) -> PeakPyramidInfo {
        PeakPyramidInfo {
            sample_rate: self.sample_rate,
            total_frames: self.total_frames,
            levels: self
                .levels
                .iter()
                .map(|lvl| PeakLevelInfo {
                    level: lvl.level,
                    frames_per_bucket: lvl.frames_per_bucket,
                    bucket_count: lvl.buckets.len() as u32,
                })
                .collect(),
        }
    }

    /// Returns a specific pyramid level by index, or `None` if out of range.
    pub fn level(&self, level: usize) -> Option<&PeakLevel> {
        self.levels.get(level)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sine_wave_produces_expected_peaks_and_rms() {
        // 4 seconds of full-scale sine with exact integer cycles per 128-frame bucket (44100/64 Hz)
        let sample_rate: usize = 44_100;
        let frames: usize = sample_rate * 4;
        let freq = sample_rate as f32 / 64.0;
        let samples: Vec<f32> = (0..frames)
            .map(|i| (2.0 * std::f32::consts::PI * freq * i as f32 / sample_rate as f32).sin())
            .collect();

        let pyramid = PeakPyramid::from_interleaved(&samples, 1, sample_rate as u32).unwrap();
        assert_eq!(pyramid.total_frames, frames as u32);
        assert_eq!(pyramid.levels.len(), 1); // 1379 <= 2048

        let lvl0 = &pyramid.levels[0];
        assert_eq!(lvl0.frames_per_bucket, 128);
        assert_eq!(lvl0.buckets.len(), frames.div_ceil(128));

        // Middle bucket should reach near ±32767 and RMS ≈ 32767 / sqrt(2) ≈ 23170
        let mid = lvl0.buckets[lvl0.buckets.len() / 2];
        assert!(mid.max > 32_400, "expected max near 32767, got {}", mid.max);
        assert!(
            mid.min < -32_400,
            "expected min near -32767, got {}",
            mid.min
        );
        let expected_rms = (32_767.0 / std::f64::consts::SQRT_2) as i16;
        assert!(
            (mid.rms - expected_rms).abs() < 600,
            "expected rms near {expected_rms}, got {}",
            mid.rms
        );
    }

    #[test]
    fn long_signal_builds_multiple_levels_down_to_at_most_2048_buckets() {
        // 100 seconds at 44 100 Hz -> 4 410 000 frames -> ~34 454 level-0 buckets -> multiple levels
        let frames = 44_100 * 100;
        let samples = vec![0.5f32; frames];
        let pyramid = PeakPyramid::from_interleaved(&samples, 1, 44_100).unwrap();

        assert!(pyramid.levels.len() > 2);
        let last = pyramid.levels.last().unwrap();
        assert!(last.buckets.len() <= MAX_TOP_LEVEL_BUCKETS);
        for pair in pyramid.levels.windows(2) {
            assert_eq!(pair[1].frames_per_bucket, pair[0].frames_per_bucket * 2);
            assert_eq!(pair[1].buckets.len(), pair[0].buckets.len().div_ceil(2));
        }

        // Round-trip binary serialization
        let bytes = last.to_le_bytes();
        let parsed = PeakLevel::from_le_bytes(&bytes).unwrap();
        assert_eq!(parsed, last.buckets);
    }
}
