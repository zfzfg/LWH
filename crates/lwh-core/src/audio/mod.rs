//! Audio decoding, resampling, peak pyramids and content hashing (plan S03).

pub mod decode;
pub mod hash;
pub mod peaks;
pub mod resample;
pub mod take;

use std::path::Path;
use std::sync::atomic::AtomicBool;

use serde::{Deserialize, Serialize};

pub use decode::{
    AudioMetadata, AudioTags, DecodedAudio, MAX_DURATION_SEC, SUPPORTED_EXTENSIONS,
    WARN_DURATION_SEC, decode_file, decode_file_with_progress, is_supported_audio_extension,
};
pub use hash::{hash_bytes, hash_file};
pub use peaks::{
    LEVEL0_FRAMES_PER_BUCKET, MAX_TOP_LEVEL_BUCKETS, PeakBucket, PeakLevel, PeakLevelInfo,
    PeakPyramid, PeakPyramidInfo,
};
pub use resample::{
    ANALYSIS_SAMPLE_RATE, adapt_channels, downmix_mono, prepare_analysis_buffer,
    prepare_playback_buffer, resample_interleaved,
};
pub use take::{
    TakePlacement, audible_flags, compensated_placement, encode_wav_mono, is_valid_take_file_name,
    level_peak_rms, peak_envelope, write_take_wav,
};

use crate::Result;

/// Stage of an ongoing audio import, sent to the UI over a progress channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum ImportStage {
    /// Computing the content hash.
    Hashing,
    /// Decoding compressed/container audio into PCM.
    Decoding,
    /// Preparing the 22 050 Hz analysis buffer and playback buffer.
    Resampling,
    /// Building the multi-resolution waveform peak pyramid.
    BuildingPeaks,
}

/// Progress update emitted while importing an audio file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct ImportProgress {
    /// Current import step.
    pub stage: ImportStage,
    /// Overall percentage `0..=100`.
    pub percent: u32,
}

/// Complete result of importing an audio file in memory, ready for playback,
/// waveform display and later DSP analysis (S05/S06).
#[derive(Debug, Clone)]
pub struct ImportedAudio {
    /// BLAKE3 file hash (`"blake3:…"`).
    pub hash: String,
    /// Decoded metadata and tags.
    pub metadata: AudioMetadata,
    /// Mono 22 050 Hz samples for beat/structure analysis (S05/S06).
    pub analysis_mono_22k: Vec<f32>,
    /// Interleaved samples resampled and channel-adapted for the output device.
    pub playback_samples: Vec<f32>,
    /// Playback buffer sample rate in Hz.
    pub playback_sample_rate: u32,
    /// Playback buffer channel count.
    pub playback_channels: u16,
    /// Original decoded samples kept so switching to a device with another rate
    /// can resample cleanly without re-reading disk.
    pub source_samples: Vec<f32>,
    /// Original decoded sample rate in Hz.
    pub source_sample_rate: u32,
    /// Original decoded channel count.
    pub source_channels: u16,
    /// Multi-resolution waveform peak pyramid.
    pub peaks: PeakPyramid,
    /// `true` when duration exceeds [`WARN_DURATION_SEC`] (20 min).
    pub long_audio_warning: bool,
}

/// Runs the full import pipeline (hash, decode, analysis & playback resample,
/// peak pyramid) with cancellation and deterministic progress updates.
pub fn import_audio_file(
    path: &Path,
    playback_sample_rate: u32,
    playback_channels: u16,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(ImportProgress),
) -> Result<ImportedAudio> {
    on_progress(ImportProgress {
        stage: ImportStage::Hashing,
        percent: 2,
    });
    let hash = hash_file(path)?;
    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        return Err(crate::Error::Cancelled);
    }

    on_progress(ImportProgress {
        stage: ImportStage::Decoding,
        percent: 10,
    });
    let decoded = decode_file_with_progress(path, cancel, &mut |frac| {
        let pct = 10 + (frac.clamp(0.0, 1.0) * 55.0).round() as u32;
        on_progress(ImportProgress {
            stage: ImportStage::Decoding,
            percent: pct,
        });
    })?;

    // A header-only/truncated file can decode to (almost) zero frames
    // without a decoder error (S16 edge audit) – importing it would strand
    // the user in a 0-second project, so reject it here with a clear message.
    if decoded.samples.is_empty() || decoded.metadata.duration_sec < 0.05 {
        return Err(crate::Error::CorruptFile(
            "audio file contains no usable samples (empty or truncated)".into(),
        ));
    }

    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        return Err(crate::Error::Cancelled);
    }
    on_progress(ImportProgress {
        stage: ImportStage::Resampling,
        percent: 68,
    });
    let analysis_mono_22k =
        prepare_analysis_buffer(&decoded.samples, decoded.channels, decoded.sample_rate)?;

    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        return Err(crate::Error::Cancelled);
    }
    on_progress(ImportProgress {
        stage: ImportStage::Resampling,
        percent: 80,
    });
    let playback_samples = prepare_playback_buffer(
        &decoded.samples,
        decoded.channels,
        decoded.sample_rate,
        playback_channels,
        playback_sample_rate,
    )?;

    if cancel.load(std::sync::atomic::Ordering::Relaxed) {
        return Err(crate::Error::Cancelled);
    }
    on_progress(ImportProgress {
        stage: ImportStage::BuildingPeaks,
        percent: 90,
    });
    let peaks =
        PeakPyramid::from_interleaved(&decoded.samples, decoded.channels, decoded.sample_rate)?;
    let long_audio_warning = decoded.metadata.duration_sec > WARN_DURATION_SEC;

    on_progress(ImportProgress {
        stage: ImportStage::BuildingPeaks,
        percent: 100,
    });

    Ok(ImportedAudio {
        hash,
        metadata: decoded.metadata,
        analysis_mono_22k,
        playback_samples,
        playback_sample_rate,
        playback_channels,
        source_samples: decoded.samples,
        source_sample_rate: decoded.sample_rate,
        source_channels: decoded.channels,
        peaks,
        long_audio_warning,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_import_pipeline_succeeds_on_fixture() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/click_120bpm.mp3");
        let cancel = AtomicBool::new(false);
        let mut stages = Vec::new();
        let imported =
            import_audio_file(&path, 48_000, 2, &cancel, &mut |p| stages.push(p)).unwrap();

        assert!(imported.hash.starts_with("blake3:"));
        assert_eq!(imported.playback_sample_rate, 48_000);
        assert_eq!(imported.playback_channels, 2);
        assert!(!imported.long_audio_warning);
        assert!(!imported.analysis_mono_22k.is_empty());
        assert!(!imported.playback_samples.is_empty());
        assert!(!imported.peaks.levels.is_empty());
        assert_eq!(stages.last().map(|s| s.percent), Some(100));
    }

    /// Minimal PCM16 WAV with a declared data size but (almost) no payload:
    /// decoders happily yield a handful of frames, so the import pipeline
    /// itself must reject the file instead of opening a 0-second project.
    fn truncated_wav(payload_bytes: usize, declared_bytes: u32) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"RIFF");
        bytes.extend_from_slice(&(36 + declared_bytes).to_le_bytes());
        bytes.extend_from_slice(b"WAVE");
        bytes.extend_from_slice(b"fmt ");
        bytes.extend_from_slice(&16u32.to_le_bytes());
        bytes.extend_from_slice(&1u16.to_le_bytes()); // PCM
        bytes.extend_from_slice(&1u16.to_le_bytes()); // mono
        bytes.extend_from_slice(&8000u32.to_le_bytes());
        bytes.extend_from_slice(&16000u32.to_le_bytes()); // byte rate
        bytes.extend_from_slice(&2u16.to_le_bytes()); // block align
        bytes.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
        bytes.extend_from_slice(b"data");
        bytes.extend_from_slice(&declared_bytes.to_le_bytes());
        bytes.extend(std::iter::repeat_n(0u8, payload_bytes));
        bytes
    }

    #[test]
    fn import_rejects_truncated_wav_without_usable_samples() {
        let dir = tempfile::tempdir().unwrap();
        // The fully empty file already fails inside the decoder; the tiny
        // one decodes to a handful of frames and must be stopped by the
        // import guard (this is the S16 regression case).
        for (name, payload, declared, fragment) in [
            ("empty.wav", 0usize, 0u32, "no playable frames"),
            ("tiny.wav", 40, 4000, "no usable samples"),
        ] {
            let path = dir.path().join(name);
            std::fs::write(&path, truncated_wav(payload, declared)).unwrap();
            let cancel = AtomicBool::new(false);
            let result = import_audio_file(&path, 48_000, 2, &cancel, &mut |_| {});
            let err = result.expect_err("truncated WAV must be rejected at import");
            assert_eq!(
                err.code(),
                crate::ErrorCode::CorruptFile,
                "{name} must surface as corruptFile, got: {err}"
            );
            assert!(
                err.to_string().contains(fragment),
                "{name} must be rejected with '{fragment}', got: {err}"
            );
        }
    }

    #[test]
    #[ignore = "Release performance check (generated 4-min 320 kbps MP3 via ffmpeg)"]
    fn benchmark_4min_320kbps_mp3_import() {
        let bench_path = std::env::temp_dir().join("lwh_bench_4min_320k.mp3");
        let status = std::process::Command::new("ffmpeg")
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=44100:duration=240",
                "-ac",
                "2",
                "-c:a",
                "libmp3lame",
                "-b:a",
                "320k",
            ])
            .arg(&bench_path)
            .output()
            .expect("ffmpeg must be installed to run the benchmark");
        assert!(status.status.success(), "ffmpeg failed: {status:?}");

        let cancel = AtomicBool::new(false);
        let t0 = std::time::Instant::now();
        let imported_44k = import_audio_file(&bench_path, 44_100, 2, &cancel, &mut |_| {}).unwrap();
        let elapsed_44k = t0.elapsed();

        let t1 = std::time::Instant::now();
        let imported_48k = import_audio_file(&bench_path, 48_000, 2, &cancel, &mut |_| {}).unwrap();
        let elapsed_48k = t1.elapsed();

        let _ = std::fs::remove_file(&bench_path);
        eprintln!(
            "4-min 320 kbps MP3 import+peaks: 44.1kHz={elapsed_44k:?} ({:.2}s), 48kHz={elapsed_48k:?} ({:.2}s)",
            imported_44k.metadata.duration_sec, imported_48k.metadata.duration_sec
        );
        assert!(
            elapsed_44k.as_secs_f64() < 2.0,
            "44.1 kHz import took {elapsed_44k:?} (>= 2s)"
        );
        assert!(
            elapsed_48k.as_secs_f64() < 2.0,
            "48 kHz import took {elapsed_48k:?} (>= 2s)"
        );
    }
}
