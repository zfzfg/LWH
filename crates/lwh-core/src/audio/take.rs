//! Scratch-track (take) helpers (plan S13): WAV encoding, level metering,
//! latency-compensated placement and mix audibility — all pure and testable
//! without audio hardware.

use std::io::Cursor;
use std::path::Path;

use hound::{SampleFormat, WavSpec, WavWriter};

use crate::{Error, Result};

/// Encodes mono `f32` samples as a 16-bit PCM WAV in memory.
pub fn encode_wav_mono(samples: &[f32], sample_rate: u32) -> Result<Vec<u8>> {
    if sample_rate == 0 {
        return Err(Error::InvalidArgument(
            "take sample rate must be positive".into(),
        ));
    }
    let spec = WavSpec {
        channels: 1,
        sample_rate,
        bits_per_sample: 16,
        sample_format: SampleFormat::Int,
    };
    let mut cursor = Cursor::new(Vec::new());
    let mut writer =
        WavWriter::new(&mut cursor, spec).map_err(|e| Error::CorruptFile(e.to_string()))?;
    for sample in samples {
        let clamped = if sample.is_finite() {
            sample.clamp(-1.0, 1.0)
        } else {
            0.0
        };
        let value =
            i16::try_from((clamped * f32::from(i16::MAX)).round() as i32).unwrap_or(i16::MAX);
        writer
            .write_sample(value)
            .map_err(|e| Error::CorruptFile(e.to_string()))?;
    }
    writer
        .finalize()
        .map_err(|e| Error::CorruptFile(e.to_string()))?;
    Ok(cursor.into_inner())
}

/// Writes mono take samples as WAV to `path` atomically (temp + rename).
pub fn write_take_wav(path: &Path, samples: &[f32], sample_rate: u32) -> Result<()> {
    let bytes = encode_wav_mono(samples, sample_rate)?;
    crate::io::write_atomic(path, &bytes)
}

/// Peak envelope of `samples` reduced to `buckets` maxima in `0..=1`
/// (0 for empty input; non-finite samples count as silence). Used for the
/// take lanes under the beat waveform.
pub fn peak_envelope(samples: &[f32], buckets: usize) -> Vec<f32> {
    if buckets == 0 || samples.is_empty() {
        return Vec::new();
    }
    let mut out = vec![0.0f32; buckets];
    for (index, sample) in samples.iter().enumerate() {
        let bucket = index * buckets / samples.len().max(1);
        let amplitude = if sample.is_finite() {
            sample.abs()
        } else {
            0.0
        };
        if amplitude > out[bucket] {
            out[bucket] = amplitude.min(1.0);
        }
    }
    out
}

/// `(peak, rms)` of one input buffer for the level meter (`0..=1`).
pub fn level_peak_rms(samples: &[f32]) -> (f32, f32) {
    if samples.is_empty() {
        return (0.0, 0.0);
    }
    let mut sum_sq = 0.0f32;
    let mut peak = 0.0f32;
    for sample in samples {
        if sample.is_finite() {
            peak = peak.max(sample.abs());
            sum_sq += sample * sample;
        }
    }
    let rms = (sum_sq / samples.len() as f32).sqrt();
    (peak.min(1.0), rms.min(1.0))
}

/// Where a recording lands on the timeline after latency compensation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TakePlacement {
    /// Timeline position (seconds) of the first kept sample.
    pub start_sec: f64,
    /// Leading captured frames dropped because compensation moved the
    /// start before the song began.
    pub trim_frames: usize,
}

/// Compensates the intent start by the device round-trip latency plus the
/// user's manual offset: a performance at timeline time *T* is captured
/// *L* seconds late, so the take must start at `T − L`. When that lands
/// before 0, the start clamps to 0 and the overflow frames are trimmed.
/// Non-finite or negative latencies count as 0.
pub fn compensated_placement(
    intent_sec: f64,
    input_latency_sec: f64,
    output_latency_sec: f64,
    manual_offset_ms: i32,
    sample_rate: u32,
) -> TakePlacement {
    let clean = |value: f64| {
        if value.is_finite() && value > 0.0 {
            value
        } else {
            0.0
        }
    };
    let intent = if intent_sec.is_finite() && intent_sec > 0.0 {
        intent_sec
    } else {
        0.0
    };
    let raw = intent - clean(input_latency_sec) - clean(output_latency_sec)
        + f64::from(manual_offset_ms) / 1000.0;
    if raw >= 0.0 {
        TakePlacement {
            start_sec: raw,
            trim_frames: 0,
        }
    } else {
        let trim_frames = (-raw * f64::from(sample_rate.max(1))).round() as usize;
        TakePlacement {
            start_sec: 0.0,
            trim_frames,
        }
    }
}

/// Whether `file_name` is a bare `.wav` name (no separators), safe to join
/// into a takes folder.
pub fn is_valid_take_file_name(file_name: &str) -> bool {
    let name = file_name.trim();
    if name.is_empty() || name.contains(['/', '\\']) {
        return false;
    }
    if !Path::new(name).file_name().is_some_and(|n| n == name) {
        return false;
    }
    match name.rsplit_once('.') {
        Some((stem, ext)) => !stem.trim_matches('.').is_empty() && ext.eq_ignore_ascii_case("wav"),
        None => false,
    }
}

/// Mix audibility per take from `(muted, solo)` flags (plan S13): muted
/// takes are always silent; when any take solos, only solo takes sound.
pub fn audible_flags(flags: &[(bool, bool)]) -> Vec<bool> {
    let any_solo = flags.iter().any(|&(_, solo)| solo);
    flags
        .iter()
        .map(|&(muted, solo)| !muted && (!any_solo || solo))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::decode_file;

    #[test]
    fn wav_round_trip_preserves_rate_duration_and_amplitude() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("take-01.wav");
        let rate = 48_000u32;
        let samples: Vec<f32> = (0..rate as usize)
            .map(|i| {
                (2.0 * std::f64::consts::PI * 440.0 * i as f64 / f64::from(rate)).sin() as f32 * 0.5
            })
            .collect();
        write_take_wav(&path, &samples, rate).unwrap();
        let decoded = decode_file(&path).unwrap();
        assert_eq!(decoded.sample_rate, rate);
        assert_eq!(decoded.channels, 1);
        assert!((decoded.metadata.duration_sec - 1.0).abs() < 0.01);
        let peak = samples
            .iter()
            .zip(decoded.samples.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0f32, f32::max);
        assert!(peak < 1e-3, "16-bit round trip drift {peak}");
    }

    #[test]
    fn envelope_reduces_to_bucket_maxima() {
        let samples = [0.1f32, -0.9, 0.2, 0.3, f32::NAN, 0.05];
        let envelope = peak_envelope(&samples, 3);
        assert_eq!(envelope.len(), 3);
        assert!((envelope[0] - 0.9).abs() < 1e-6);
        assert!((envelope[1] - 0.3).abs() < 1e-6);
        assert!(peak_envelope(&[], 4).is_empty());
        assert!(peak_envelope(&samples, 0).is_empty());
    }

    #[test]
    fn level_peak_and_rms_are_bounded() {
        let (peak, rms) = level_peak_rms(&[0.5, -0.25, 0.0]);
        assert!((peak - 0.5).abs() < 1e-6);
        assert!((rms - (0.3125f32 / 3.0).sqrt()).abs() < 1e-6);
        assert_eq!(level_peak_rms(&[]), (0.0, 0.0));
        assert_eq!(level_peak_rms(&[f32::INFINITY]), (0.0, 0.0));
    }

    #[test]
    fn placement_compensates_latency_and_manual_offset() {
        // 10 ms in + 15 ms out at intent 2.0 s -> 1.975 s, no trim.
        let placed = compensated_placement(2.0, 0.010, 0.015, 0, 48_000);
        assert!((placed.start_sec - 1.975).abs() < 1e-9);
        assert_eq!(placed.trim_frames, 0);
        // Manual +20 ms moves the start later again.
        let nudged = compensated_placement(2.0, 0.010, 0.015, 20, 48_000);
        assert!((nudged.start_sec - 1.995).abs() < 1e-9);
        // Before the song: clamp to 0 and trim the overflow (25 ms @48k).
        let clamped = compensated_placement(0.010, 0.010, 0.015, 0, 48_000);
        assert_eq!(clamped.start_sec, 0.0);
        assert_eq!(clamped.trim_frames, 720);
        // Non-finite latencies count as zero.
        let clean = compensated_placement(1.0, f64::NAN, -1.0, 0, 48_000);
        assert_eq!(clean.start_sec, 1.0);
    }

    #[test]
    fn audible_flags_honor_mute_and_solo() {
        assert_eq!(
            audible_flags(&[(false, false), (false, false)]),
            [true, true]
        );
        assert_eq!(
            audible_flags(&[(true, false), (false, false)]),
            [false, true]
        );
        assert_eq!(
            audible_flags(&[(false, true), (false, false), (true, true)]),
            [true, false, false]
        );
        assert!(audible_flags(&[]).is_empty());
    }

    #[test]
    fn take_file_names_must_be_bare_wav() {
        assert!(is_valid_take_file_name("take-01.wav"));
        assert!(is_valid_take_file_name("Take 2.WAV"));
        assert!(!is_valid_take_file_name("../take.wav"));
        assert!(!is_valid_take_file_name("sub/take.wav"));
        assert!(!is_valid_take_file_name("take.mp3"));
        assert!(!is_valid_take_file_name(""));
        assert!(!is_valid_take_file_name(".wav"));
    }
}
