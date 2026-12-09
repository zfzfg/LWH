//! Mono downmixing, sample-rate conversion (`rubato`) and channel adaptation.

use audioadapter_buffers::direct::InterleavedSlice;
use rubato::{
    Async, FixedAsync, Resampler, SincInterpolationParameters, SincInterpolationType,
    WindowFunction,
};

use crate::{Error, Result};

/// Target sample rate for DSP analysis (plan S03 / S05).
pub const ANALYSIS_SAMPLE_RATE: u32 = 22_050;

const SINC_CHUNK_FRAMES: usize = 1024;

/// Averages all channels per frame into a single mono `Vec<f32>`.
pub fn downmix_mono(samples: &[f32], channels: u16) -> Result<Vec<f32>> {
    let ch = usize::from(channels);
    if ch == 0 {
        return Err(Error::InvalidArgument("channels must be > 0".into()));
    }
    if !samples.len().is_multiple_of(ch) {
        return Err(Error::InvalidArgument(
            "sample count is not a multiple of channel count".into(),
        ));
    }
    if ch == 1 {
        return Ok(samples.to_vec());
    }
    if ch == 2 {
        let mut mono = Vec::with_capacity(samples.len() / 2);
        let (frames, _) = samples.as_chunks::<2>();
        for frame in frames {
            mono.push(0.5 * (frame[0] + frame[1]));
        }
        return Ok(mono);
    }
    let inv = 1.0 / ch as f32;
    let mut mono = Vec::with_capacity(samples.len() / ch);
    for frame in samples.chunks_exact(ch) {
        let sum: f32 = frame.iter().copied().sum();
        mono.push(sum * inv);
    }
    Ok(mono)
}

/// Resamples interleaved `f32` audio from `src_rate` to `dst_rate` using
/// windowed sinc interpolation (`rubato`).
pub fn resample_interleaved(
    samples: &[f32],
    channels: u16,
    src_rate: u32,
    dst_rate: u32,
) -> Result<Vec<f32>> {
    let ch = usize::from(channels);
    if ch == 0 || src_rate == 0 || dst_rate == 0 {
        return Err(Error::InvalidArgument(
            "channels and sample rates must be > 0".into(),
        ));
    }
    if !samples.len().is_multiple_of(ch) {
        return Err(Error::InvalidArgument(
            "sample count is not a multiple of channel count".into(),
        ));
    }
    if samples.is_empty() || src_rate == dst_rate {
        return Ok(samples.to_vec());
    }

    let frames = samples.len() / ch;
    let ratio = f64::from(dst_rate) / f64::from(src_rate);
    let params = SincInterpolationParameters {
        sinc_len: 128,
        f_cutoff: None,
        oversampling_factor: 128,
        interpolation: SincInterpolationType::Cubic,
        window: WindowFunction::BlackmanHarris2,
    };

    let mut resampler = Async::<f32>::new_sinc(
        ratio,
        1.0,
        &params,
        SINC_CHUNK_FRAMES,
        ch,
        FixedAsync::Input,
    )
    .map_err(|err| Error::InvalidArgument(format!("failed to create resampler: {err}")))?;

    let input = InterleavedSlice::new(samples, ch, frames)
        .map_err(|err| Error::InvalidArgument(format!("invalid input buffer layout: {err}")))?;

    let output = resampler
        .process_all(&input, frames, None)
        .map_err(|err| Error::InvalidArgument(format!("resampling failed: {err}")))?;

    Ok(output.take_data())
}

/// Prepares the 22 050 Hz mono analysis buffer from decoded audio.
pub fn prepare_analysis_buffer(samples: &[f32], channels: u16, src_rate: u32) -> Result<Vec<f32>> {
    let mono = downmix_mono(samples, channels)?;
    resample_interleaved(&mono, 1, src_rate, ANALYSIS_SAMPLE_RATE)
}

/// Maps interleaved `src_channels` audio to `dst_channels`.
pub fn adapt_channels(samples: &[f32], src_channels: u16, dst_channels: u16) -> Result<Vec<f32>> {
    let src = usize::from(src_channels);
    let dst = usize::from(dst_channels);
    if src == 0 || dst == 0 {
        return Err(Error::InvalidArgument("channels must be > 0".into()));
    }
    if !samples.len().is_multiple_of(src) {
        return Err(Error::InvalidArgument(
            "sample count is not a multiple of source channel count".into(),
        ));
    }
    if src == dst {
        return Ok(samples.to_vec());
    }
    if dst == 1 {
        return downmix_mono(samples, src_channels);
    }

    let frames = samples.len() / src;
    let mut out = vec![0.0f32; frames * dst];

    match src {
        1 => {
            // Mono -> stereo/multichannel: copy to front L/R, leave surround silent.
            for (i, &s) in samples.iter().enumerate() {
                let base = i * dst;
                out[base] = s;
                out[base + 1] = s;
            }
        }
        2 => {
            // Stereo -> multichannel (dst >= 3): L/R on first two channels.
            let (frames, _) = samples.as_chunks::<2>();
            for (i, frame) in frames.iter().enumerate() {
                let base = i * dst;
                out[base] = frame[0];
                out[base + 1] = frame[1];
            }
        }
        _ => {
            // Multichannel -> stereo/N-channel: keep L/R and fold center if present.
            for (i, frame) in samples.chunks_exact(src).enumerate() {
                let base = i * dst;
                if src >= 3 && dst == 2 {
                    let center = frame[2] * std::f32::consts::FRAC_1_SQRT_2;
                    out[base] = (frame[0] + center).clamp(-1.0, 1.0);
                    out[base + 1] = (frame[1] + center).clamp(-1.0, 1.0);
                } else {
                    let copy = src.min(dst);
                    out[base..base + copy].copy_from_slice(&frame[..copy]);
                }
            }
        }
    }

    Ok(out)
}

/// Resamples and adapts channels to match the audio output device configuration.
pub fn prepare_playback_buffer(
    samples: &[f32],
    src_channels: u16,
    src_rate: u32,
    dst_channels: u16,
    dst_rate: u32,
) -> Result<Vec<f32>> {
    // Downmix/adapt before resampling whenever the target has fewer channels to
    // avoid resampling redundant channels.
    if dst_channels < src_channels {
        let adapted = adapt_channels(samples, src_channels, dst_channels)?;
        resample_interleaved(&adapted, dst_channels, src_rate, dst_rate)
    } else {
        let resampled = resample_interleaved(samples, src_channels, src_rate, dst_rate)?;
        adapt_channels(&resampled, src_channels, dst_channels)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resampler_produces_expected_output_length() {
        let src_rate = 44_100u32;
        let dst_rate = 48_000u32;
        let frames = 44_100usize; // 1.0 second stereo
        let input: Vec<f32> = (0..frames * 2)
            .map(|i| ((i / 2) as f32 * 0.02).sin() * 0.5)
            .collect();

        let resampled = resample_interleaved(&input, 2, src_rate, dst_rate).unwrap();
        let out_frames = resampled.len() / 2;
        assert!(
            (out_frames as isize - dst_rate as isize).abs() <= 4,
            "expected ~48000 frames, got {out_frames}"
        );
    }

    #[test]
    fn analysis_buffer_downmixes_and_resamples_to_22050() {
        let frames = 48_000usize;
        let mut stereo = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let s = (2.0 * std::f32::consts::PI * 220.0 * i as f32 / 48_000.0).sin();
            stereo.push(s);
            stereo.push(-s * 0.5);
        }

        let mono = prepare_analysis_buffer(&stereo, 2, 48_000).unwrap();
        assert!(
            (mono.len() as isize - 22_050).abs() <= 4,
            "expected ~22050 mono samples, got {}",
            mono.len()
        );
    }

    #[test]
    fn short_clip_resamples_without_error() {
        let input = vec![0.25f32; 120];
        let out = resample_interleaved(&input, 1, 22_050, 48_000).unwrap();
        let expected = (120.0f64 * 48_000.0 / 22_050.0).ceil() as usize;
        assert!((out.len() as isize - expected as isize).abs() <= 4);
    }

    #[test]
    fn channel_adaptation_handles_mono_stereo_and_multichannel() {
        let mono = vec![0.5, -0.25];
        assert_eq!(
            adapt_channels(&mono, 1, 2).unwrap(),
            vec![0.5, 0.5, -0.25, -0.25]
        );
        assert_eq!(
            downmix_mono(&[0.5, -0.5, 1.0, 0.0], 2).unwrap(),
            vec![0.0, 0.5]
        );
    }
}
