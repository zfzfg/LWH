//! Audio decoding via Symphonia 0.6 + `symphonia-adapter-libopus` with an
//! optional system `ffmpeg` fallback for codecs Symphonia does not support
//! (e.g. HE-AAC). Never bundles `ffmpeg` (plan D07).

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::LazyLock;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use symphonia::core::codecs::audio::{AudioCodecParameters, AudioDecoder, AudioDecoderOptions};
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::well_known::FORMAT_ID_ISOMP4;
use symphonia::core::formats::{FormatOptions, FormatReader, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, MetadataRevision, StandardTag};
use symphonia_adapter_libopus::OpusDecoder;

use crate::{Error, Result};

/// Warn the user above 20 minutes of audio (memory & analysis time, plan S03).
pub const WARN_DURATION_SEC: f64 = 20.0 * 60.0;
/// Abort decoding above 60 minutes of audio to protect memory (plan S03).
pub const MAX_DURATION_SEC: f64 = 60.0 * 60.0;

/// Supported audio file extensions (lowercase, without leading dot).
pub const SUPPORTED_EXTENSIONS: &[&str] = &[
    "mp3", "wav", "flac", "ogg", "aac", "m4a", "opus", "aiff", "aif",
];

static CODEC_REGISTRY: LazyLock<CodecRegistry> = LazyLock::new(|| {
    let mut registry = CodecRegistry::new();
    symphonia::default::register_enabled_codecs(&mut registry);
    registry.register_audio_decoder::<OpusDecoder>();
    registry
});

/// Optional descriptive tags extracted from the audio file container.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AudioTags {
    /// Track title tag, if present and non-empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub title: Option<String>,
    /// Track artist tag, if present and non-empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub artist: Option<String>,
}

/// Technical metadata of a decoded audio file.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AudioMetadata {
    /// Total duration in seconds.
    pub duration_sec: f64,
    /// Original sample rate in Hz.
    pub sample_rate: u32,
    /// Original channel count.
    pub channels: u16,
    /// Short codec identifier (e.g. `"mp3"`, `"flac"`, `"opus"`).
    pub codec: String,
    /// Source bit depth when known (e.g. `16`, `24`, `32`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "specta", specta(optional))]
    pub bit_depth: Option<u32>,
    /// Embedded container tags.
    pub tags: AudioTags,
}

/// Fully decoded audio held in memory as interleaved `f32` samples (`-1.0..=1.0`).
#[derive(Debug, Clone)]
pub struct DecodedAudio {
    /// Original sample rate in Hz.
    pub sample_rate: u32,
    /// Channel count.
    pub channels: u16,
    /// Number of decoded frames (`samples.len() / channels`).
    pub frames: usize,
    /// Interleaved `f32` PCM samples.
    pub samples: Vec<f32>,
    /// Extracted metadata and tags.
    pub metadata: AudioMetadata,
}

/// Returns `true` when `path` has a recognized audio file extension.
pub fn is_supported_audio_extension(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    SUPPORTED_EXTENSIONS.contains(&lower.as_str())
}

/// Decodes `path` to interleaved `f32` PCM samples without progress updates.
pub fn decode_file(path: &Path) -> Result<DecodedAudio> {
    let cancel = AtomicBool::new(false);
    decode_file_with_progress(path, &cancel, &mut |_| {})
}

/// Decodes `path` to interleaved `f32` PCM samples, reporting progress (`0.0..=1.0`)
/// and honouring `cancel`.
pub fn decode_file_with_progress(
    path: &Path,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(f64),
) -> Result<DecodedAudio> {
    if cancel.load(Ordering::Relaxed) {
        return Err(Error::Cancelled);
    }

    let meta = std::fs::metadata(path).map_err(|err| Error::io(path, err))?;
    if meta.len() == 0 {
        return Err(Error::CorruptFile("audio file is empty".into()));
    }

    match decode_with_symphonia(path, cancel, on_progress) {
        Ok(decoded) => Ok(decoded),
        Err(
            err
            @ (Error::NotFound(_) | Error::Io { .. } | Error::TooLong { .. } | Error::Cancelled),
        ) => Err(err),
        Err(symphonia_err) => {
            if cancel.load(Ordering::Relaxed) {
                return Err(Error::Cancelled);
            }
            match decode_with_ffmpeg(path, cancel, on_progress) {
                Ok(Some(decoded)) => {
                    log::info!(
                        "decoded `{}` via system ffmpeg fallback after symphonia error: {symphonia_err}",
                        path.display()
                    );
                    Ok(decoded)
                }
                Ok(None) => Err(symphonia_err),
                Err(ffmpeg_err @ (Error::TooLong { .. } | Error::Cancelled)) => Err(ffmpeg_err),
                Err(ffmpeg_err) => {
                    log::debug!(
                        "ffmpeg fallback also failed for `{}`: {ffmpeg_err}",
                        path.display()
                    );
                    Err(symphonia_err)
                }
            }
        }
    }
}

fn non_empty_trimmed(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_owned())
    }
}

fn collect_tags_from_revision(rev: &MetadataRevision, tags: &mut AudioTags) {
    let mut album_artist: Option<String> = None;
    for tag in &rev.media.tags {
        if let Some(std_tag) = &tag.std {
            match std_tag {
                StandardTag::TrackTitle(v) => {
                    if let Some(clean) = non_empty_trimmed(v) {
                        tags.title = Some(clean);
                    }
                }
                StandardTag::Artist(v) => {
                    if let Some(clean) = non_empty_trimmed(v) {
                        tags.artist = Some(clean);
                    }
                }
                StandardTag::AlbumArtist(v) => {
                    if let Some(clean) = non_empty_trimmed(v) {
                        album_artist = Some(clean);
                    }
                }
                _ => {}
            }
        }
    }
    if tags.artist.is_none() {
        tags.artist = album_artist;
    }
}

fn collect_all_tags(format: &mut dyn FormatReader, tags: &mut AudioTags) {
    let mut meta = format.metadata();
    loop {
        if let Some(rev) = meta.current() {
            collect_tags_from_revision(rev, tags);
        }
        if meta.pop().is_none() {
            break;
        }
    }
}

fn estimate_track_duration_sec(
    track: &symphonia::core::formats::Track,
    sample_rate: u32,
) -> Option<f64> {
    if let (Some(tb), Some(dur)) = (track.time_base, track.duration) {
        return Some(tb.calc_duration_saturating(dur).as_secs_f64());
    }
    if let Some(num_frames) = track.num_frames
        && sample_rate > 0
    {
        return Some(num_frames as f64 / f64::from(sample_rate));
    }
    None
}

fn map_symphonia_err(err: SymphoniaError) -> Error {
    match err {
        SymphoniaError::IoError(io_err) => Error::CorruptFile(io_err.to_string()),
        SymphoniaError::Unsupported(msg) => Error::UnsupportedFormat(msg.to_string()),
        SymphoniaError::DecodeError(msg) => Error::CorruptFile(msg.to_string()),
        SymphoniaError::SeekError(msg) => Error::CorruptFile(format!("{msg:?}")),
        SymphoniaError::LimitError(msg) => Error::CorruptFile(msg.to_string()),
        SymphoniaError::ResetRequired => Error::CorruptFile("unexpected stream reset".into()),
        other => Error::CorruptFile(other.to_string()),
    }
}

fn track_audio_params(
    format: &dyn FormatReader,
) -> Result<(u32, AudioCodecParameters, Option<f64>, Option<u64>)> {
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(|| Error::UnsupportedFormat("no audio track found".into()))?;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|p| p.audio())
        .ok_or_else(|| Error::UnsupportedFormat("missing audio codec parameters".into()))?
        .clone();
    let sample_rate = params.sample_rate.unwrap_or(0);
    let est_duration = estimate_track_duration_sec(track, sample_rate);
    Ok((track.id, params, est_duration, track.num_frames))
}

fn decode_with_symphonia(
    path: &Path,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(f64),
) -> Result<DecodedAudio> {
    let file = File::open(path).map_err(|err| Error::io(path, err))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            mss,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(map_symphonia_err)?;

    let format_id = format.format_info().format;
    let (mut track_id, mut audio_params, est_duration, est_frames) =
        track_audio_params(format.as_ref())?;

    if let Some(dur) = est_duration
        && dur > MAX_DURATION_SEC
    {
        return Err(Error::TooLong {
            duration_sec: dur.ceil() as u64,
            max_sec: MAX_DURATION_SEC as u64,
        });
    }

    let mut decoder: Box<dyn AudioDecoder> = CODEC_REGISTRY
        .make_audio_decoder(&audio_params, &AudioDecoderOptions::default())
        .map_err(map_symphonia_err)?;

    let mut tags = AudioTags::default();
    collect_all_tags(format.as_mut(), &mut tags);

    let mut sample_rate = audio_params.sample_rate.unwrap_or(0);
    let mut channels = audio_params
        .channels
        .as_ref()
        .map(|c| c.count() as u16)
        .unwrap_or(0);
    let codec_name = decoder.codec_info().short_name.to_owned();
    let bit_depth = audio_params
        .bits_per_sample
        .or(audio_params.bits_per_coded_sample);

    let initial_cap = est_frames
        .and_then(|f| usize::try_from(f).ok())
        .unwrap_or(0)
        .saturating_mul(usize::from(channels.max(1)));
    let mut samples: Vec<f32> = Vec::with_capacity(initial_cap);
    let mut scratch: Vec<f32> = Vec::new();
    let mut decoded_frames: usize = 0;
    let mut packet_count: u64 = 0;
    let mut decode_errors: u64 = 0;

    loop {
        if packet_count.is_multiple_of(32) && cancel.load(Ordering::Relaxed) {
            return Err(Error::Cancelled);
        }

        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(SymphoniaError::ResetRequired) => {
                let (new_id, new_params, _, _) = track_audio_params(format.as_ref())?;
                track_id = new_id;
                audio_params = new_params;
                decoder = CODEC_REGISTRY
                    .make_audio_decoder(&audio_params, &AudioDecoderOptions::default())
                    .map_err(map_symphonia_err)?;
                continue;
            }
            Err(SymphoniaError::IoError(err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof && decoded_frames > 0 =>
            {
                break;
            }
            Err(err) => return Err(map_symphonia_err(err)),
        };

        if packet.track_id != track_id {
            continue;
        }
        packet_count += 1;

        match decoder.decode(&packet) {
            Ok(audio_buf) => {
                let spec = audio_buf.spec();
                if sample_rate == 0 {
                    sample_rate = spec.rate();
                }
                if channels == 0 {
                    channels = spec.channels().count() as u16;
                }
                if sample_rate == 0 || channels == 0 {
                    return Err(Error::CorruptFile(
                        "decoded frame has invalid sample rate or channel count".into(),
                    ));
                }

                let block_frames = audio_buf.frames();
                if block_frames == 0 {
                    continue;
                }

                let next_frames = decoded_frames.saturating_add(block_frames);
                if next_frames as f64 / f64::from(sample_rate) > MAX_DURATION_SEC {
                    return Err(Error::TooLong {
                        duration_sec: (next_frames as f64 / f64::from(sample_rate)).ceil() as u64,
                        max_sec: MAX_DURATION_SEC as u64,
                    });
                }

                let needed = audio_buf.samples_interleaved();
                if scratch.len() < needed {
                    scratch.resize(needed, 0.0);
                }
                audio_buf.copy_to_slice_interleaved(&mut scratch[..needed]);
                samples.extend_from_slice(&scratch[..needed]);
                decoded_frames = next_frames;

                if packet_count.is_multiple_of(32) {
                    let progress = match est_frames {
                        Some(total) if total > 0 => {
                            (decoded_frames as f64 / total as f64).min(0.99)
                        }
                        _ => 1.0 - (-((decoded_frames as f64) / 2_000_000.0)).exp(),
                    };
                    on_progress(progress);
                }
            }
            Err(SymphoniaError::DecodeError(msg)) => {
                decode_errors += 1;
                log::debug!("skipping corrupt packet in {}: {msg}", path.display());
            }
            Err(err) => return Err(map_symphonia_err(err)),
        }
    }

    // Collect any trailing metadata (e.g. ID3v1 at end of MP3).
    collect_all_tags(format.as_mut(), &mut tags);

    if decoded_frames == 0 || sample_rate == 0 || channels == 0 {
        let reason = if decode_errors > 0 {
            "all audio packets failed to decode"
        } else {
            "audio file contains no playable frames"
        };
        return Err(Error::CorruptFile(reason.into()));
    }

    // Symphonia's AAC decoder does not apply ISO-MP4 `elst` gapless edit lists,
    // leaving ~1024 encoder priming samples and end padding in `.m4a` files.
    if format_id == FORMAT_ID_ISOMP4
        && codec_name == "aac"
        && let Some((trim_start, target_frames)) = read_mp4_edit_trim(path, track_id, sample_rate)
    {
        let ch = usize::from(channels);
        if trim_start > 0 && trim_start < decoded_frames {
            samples.drain(..trim_start * ch);
            decoded_frames -= trim_start;
        }
        if target_frames > 0 && decoded_frames > target_frames {
            samples.truncate(target_frames * ch);
            decoded_frames = target_frames;
        }
    }

    on_progress(1.0);
    let duration_sec = decoded_frames as f64 / f64::from(sample_rate);
    let metadata = AudioMetadata {
        duration_sec,
        sample_rate,
        channels,
        codec: codec_name,
        bit_depth,
        tags,
    };

    Ok(DecodedAudio {
        sample_rate,
        channels,
        frames: decoded_frames,
        samples,
        metadata,
    })
}

fn read_u32_be(buf: &[u8]) -> Option<u32> {
    buf.get(..4)
        .and_then(|s| s.try_into().ok())
        .map(u32::from_be_bytes)
}

fn read_u64_be(buf: &[u8]) -> Option<u64> {
    buf.get(..8)
        .and_then(|s| s.try_into().ok())
        .map(u64::from_be_bytes)
}

fn read_u16_be(buf: &[u8]) -> Option<u16> {
    buf.get(..2)
        .and_then(|s| s.try_into().ok())
        .map(u16::from_be_bytes)
}

/// Walks ISO-BMFF boxes inside `moov` to extract `(trim_start_frames, target_frames)`
/// from `elst` for `track_id`, so AAC priming/padding is removed accurately.
fn read_mp4_edit_trim(path: &Path, track_id: u32, sample_rate: u32) -> Option<(usize, usize)> {
    const MAX_MOOV_BYTES: usize = 8 * 1024 * 1024;
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    let mut pos = 0u64;
    let mut moov_data = None;

    while pos + 8 <= file_len {
        file.seek(SeekFrom::Start(pos)).ok()?;
        let mut hdr = [0u8; 16];
        let n = file.read(&mut hdr[..8]).ok()?;
        if n < 8 {
            break;
        }
        let raw_size = u64::from(read_u32_be(&hdr[0..4])?);
        let box_type: [u8; 4] = hdr[4..8].try_into().ok()?;
        let (header_len, box_size) = match raw_size {
            0 => (8u64, file_len.saturating_sub(pos)),
            1 => {
                file.read_exact(&mut hdr[8..16]).ok()?;
                (16u64, read_u64_be(&hdr[8..16])?)
            }
            s => (8u64, s),
        };
        if box_size < header_len || pos.saturating_add(box_size) > file_len {
            break;
        }
        if &box_type == b"moov" {
            let payload_len = usize::try_from(box_size - header_len).ok()?;
            if payload_len > MAX_MOOV_BYTES {
                return None;
            }
            let mut buf = vec![0u8; payload_len];
            file.read_exact(&mut buf).ok()?;
            moov_data = Some(buf);
            break;
        }
        pos += box_size;
    }

    let moov = moov_data?;
    let mut mvhd_timescale: Option<u32> = None;
    let mut traks: Vec<&[u8]> = Vec::new();
    for (typ, payload) in iter_mp4_boxes(&moov) {
        match typ {
            b"mvhd" => mvhd_timescale = parse_mvhd_timescale(payload),
            b"trak" => traks.push(payload),
            _ => {}
        }
    }
    let mvhd_ts = mvhd_timescale.filter(|&t| t > 0)?;

    for trak in traks {
        let mut this_id: Option<u32> = None;
        let mut elst_entry: Option<(u64, i64)> = None;
        let mut mdhd_ts: Option<u32> = None;

        for (typ, payload) in iter_mp4_boxes(trak) {
            match typ {
                b"tkhd" => this_id = parse_tkhd_id(payload),
                b"edts" => {
                    for (sub_typ, sub_payload) in iter_mp4_boxes(payload) {
                        if sub_typ == b"elst" {
                            elst_entry = parse_first_playable_elst(sub_payload);
                        }
                    }
                }
                b"mdia" => {
                    for (sub_typ, sub_payload) in iter_mp4_boxes(payload) {
                        if sub_typ == b"mdhd" {
                            mdhd_ts = parse_mdhd_timescale(sub_payload);
                        }
                    }
                }
                _ => {}
            }
        }

        if this_id == Some(track_id)
            && let (Some((seg_dur, media_time)), Some(mdhd_ts)) = (elst_entry, mdhd_ts)
            && mdhd_ts > 0
            && media_time >= 0
        {
            let trim_start = ((media_time as u128 * u128::from(sample_rate)
                + u128::from(mdhd_ts) / 2)
                / u128::from(mdhd_ts)) as usize;
            let target_frames = ((u128::from(seg_dur) * u128::from(sample_rate)
                + u128::from(mvhd_ts) / 2)
                / u128::from(mvhd_ts)) as usize;
            return Some((trim_start, target_frames));
        }
    }
    None
}

fn iter_mp4_boxes(mut buf: &[u8]) -> impl Iterator<Item = (&[u8; 4], &[u8])> {
    std::iter::from_fn(move || {
        if buf.len() < 8 {
            return None;
        }
        let raw_size = usize::try_from(read_u32_be(&buf[0..4])?).ok()?;
        let typ: &[u8; 4] = buf[4..8].try_into().ok()?;
        let (hdr, size) = match raw_size {
            0 => (8usize, buf.len()),
            1 => {
                if buf.len() < 16 {
                    return None;
                }
                (16usize, usize::try_from(read_u64_be(&buf[8..16])?).ok()?)
            }
            s => (8usize, s),
        };
        if size < hdr || size > buf.len() {
            return None;
        }
        let payload = &buf[hdr..size];
        buf = &buf[size..];
        Some((typ, payload))
    })
}

fn parse_mvhd_timescale(payload: &[u8]) -> Option<u32> {
    let version = *payload.first()?;
    match version {
        0 => read_u32_be(payload.get(12..16)?),
        1 => read_u32_be(payload.get(20..24)?),
        _ => None,
    }
}

fn parse_tkhd_id(payload: &[u8]) -> Option<u32> {
    let version = *payload.first()?;
    match version {
        0 => read_u32_be(payload.get(12..16)?),
        1 => read_u32_be(payload.get(20..24)?),
        _ => None,
    }
}

fn parse_mdhd_timescale(payload: &[u8]) -> Option<u32> {
    let version = *payload.first()?;
    match version {
        0 => read_u32_be(payload.get(12..16)?),
        1 => read_u32_be(payload.get(20..24)?),
        _ => None,
    }
}

fn parse_first_playable_elst(payload: &[u8]) -> Option<(u64, i64)> {
    let version = *payload.first()?;
    let count = read_u32_be(payload.get(4..8)?)? as usize;
    let mut offset = 8usize;
    for _ in 0..count {
        match version {
            0 => {
                let dur = u64::from(read_u32_be(payload.get(offset..offset + 4)?)?);
                let media_time =
                    i64::from(read_u32_be(payload.get(offset + 4..offset + 8)?)? as i32);
                let _rate_int = read_u16_be(payload.get(offset + 8..offset + 10)?)?;
                offset += 12;
                if media_time >= 0 {
                    return Some((dur, media_time));
                }
            }
            1 => {
                let dur = read_u64_be(payload.get(offset..offset + 8)?)?;
                let media_time = read_u64_be(payload.get(offset + 8..offset + 16)?)? as i64;
                let _rate_int = read_u16_be(payload.get(offset + 16..offset + 18)?)?;
                offset += 20;
                if media_time >= 0 {
                    return Some((dur, media_time));
                }
            }
            _ => return None,
        }
    }
    None
}

fn configure_background_command(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

#[derive(Default)]
struct FfprobeInfo {
    sample_rate: u32,
    channels: u16,
    codec: String,
    bit_depth: Option<u32>,
    duration_sec: Option<f64>,
    tags: AudioTags,
}

fn probe_with_ffprobe(path: &Path) -> Result<Option<FfprobeInfo>> {
    let mut cmd = Command::new("ffprobe");
    configure_background_command(&mut cmd);
    cmd.args([
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=sample_rate,channels,codec_name,bits_per_raw_sample,duration:format=duration:format_tags=title,artist",
        "-of",
        "default=noprint_wrappers=1",
    ])
    .arg(path)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let output = match cmd.output() {
        Ok(out) => out,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(Error::UnsupportedFormat(format!("ffprobe failed: {err}"))),
    };
    if !output.status.success() {
        return Err(Error::CorruptFile(
            String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        ));
    }

    let text = String::from_utf8_lossy(&output.stdout);
    let mut info = FfprobeInfo::default();
    for line in text.lines() {
        let Some((key, val)) = line.split_once('=') else {
            continue;
        };
        let val = val.trim();
        match key.trim() {
            "sample_rate" => {
                if let Ok(sr) = val.parse::<u32>() {
                    info.sample_rate = sr;
                }
            }
            "channels" => {
                if let Ok(ch) = val.parse::<u16>() {
                    info.channels = ch;
                }
            }
            "codec_name" if !val.is_empty() && val != "N/A" => {
                info.codec = val.to_owned();
            }
            "bits_per_raw_sample" => {
                if let Ok(bits) = val.parse::<u32>()
                    && bits > 0
                {
                    info.bit_depth = Some(bits);
                }
            }
            "duration" => {
                if let Ok(dur) = val.parse::<f64>()
                    && dur.is_finite()
                    && dur > 0.0
                {
                    info.duration_sec = Some(dur);
                }
            }
            "TAG:title" => info.tags.title = non_empty_trimmed(val),
            "TAG:artist" => info.tags.artist = non_empty_trimmed(val),
            _ => {}
        }
    }

    if info.sample_rate == 0 || info.channels == 0 {
        return Err(Error::UnsupportedFormat(
            "ffprobe found no audio stream".into(),
        ));
    }
    Ok(Some(info))
}

fn decode_with_ffmpeg(
    path: &Path,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(f64),
) -> Result<Option<DecodedAudio>> {
    let Some(probe) = probe_with_ffprobe(path)? else {
        return Ok(None);
    };

    if let Some(dur) = probe.duration_sec
        && dur > MAX_DURATION_SEC
    {
        return Err(Error::TooLong {
            duration_sec: dur.ceil() as u64,
            max_sec: MAX_DURATION_SEC as u64,
        });
    }

    let mut cmd = Command::new("ffmpeg");
    configure_background_command(&mut cmd);
    cmd.args(["-v", "error", "-i"])
        .arg(path)
        .args([
            "-vn",
            "-sn",
            "-dn",
            "-f",
            "f32le",
            "-acodec",
            "pcm_f32le",
            "pipe:1",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(Error::UnsupportedFormat(format!("ffmpeg failed: {err}"))),
    };

    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(Error::UnsupportedFormat("ffmpeg stdout unavailable".into()));
    };

    let max_bytes = (MAX_DURATION_SEC as usize)
        .saturating_mul(probe.sample_rate as usize)
        .saturating_mul(usize::from(probe.channels))
        .saturating_mul(4);

    let mut raw_bytes = Vec::new();
    let mut chunk = [0u8; 64 * 1024];
    let est_bytes = probe
        .duration_sec
        .map(|d| (d * f64::from(probe.sample_rate) * f64::from(probe.channels) * 4.0) as usize)
        .unwrap_or(0);

    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Error::Cancelled);
        }
        let read = stdout
            .read(&mut chunk)
            .map_err(|err| Error::CorruptFile(err.to_string()))?;
        if read == 0 {
            break;
        }
        if raw_bytes.len().saturating_add(read) > max_bytes {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Error::TooLong {
                duration_sec: (MAX_DURATION_SEC as u64) + 1,
                max_sec: MAX_DURATION_SEC as u64,
            });
        }
        raw_bytes.extend_from_slice(&chunk[..read]);
        if est_bytes > 0 {
            on_progress((raw_bytes.len() as f64 / est_bytes as f64).min(0.99));
        }
    }

    let status = child
        .wait()
        .map_err(|err| Error::CorruptFile(err.to_string()))?;
    if !status.success() {
        return Err(Error::CorruptFile(
            "ffmpeg failed while decoding audio".into(),
        ));
    }

    let frame_bytes = usize::from(probe.channels) * 4;
    let usable_bytes = raw_bytes.len() - (raw_bytes.len() % frame_bytes);
    if usable_bytes == 0 {
        return Err(Error::CorruptFile(
            "ffmpeg produced zero audio frames".into(),
        ));
    }

    let mut samples = Vec::with_capacity(usable_bytes / 4);
    let (chunks, _) = raw_bytes[..usable_bytes].as_chunks::<4>();
    for bytes in chunks {
        samples.push(f32::from_le_bytes(*bytes));
    }

    let frames = samples.len() / usize::from(probe.channels);
    let duration_sec = frames as f64 / f64::from(probe.sample_rate);
    on_progress(1.0);

    Ok(Some(DecodedAudio {
        sample_rate: probe.sample_rate,
        channels: probe.channels,
        frames,
        samples,
        metadata: AudioMetadata {
            duration_sec,
            sample_rate: probe.sample_rate,
            channels: probe.channels,
            codec: if probe.codec.is_empty() {
                "ffmpeg".into()
            } else {
                probe.codec
            },
            bit_depth: probe.bit_depth,
            tags: probe.tags,
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixture(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures")
            .join(name)
    }

    #[test]
    fn decodes_all_supported_format_fixtures_within_10ms() {
        // Expected durations match `ffprobe` for each encoded fixture (MP3 at 22.05 kHz
        // carries 576-sample frame rounding; Opus carries 6.5 ms framing).
        let cases: &[(&str, u32, f64, bool)] = &[
            ("click_120bpm.wav", 22_050, 3.0, false),
            ("click_120bpm_24bit.wav", 22_050, 3.0, false),
            ("click_120bpm_f32.wav", 22_050, 3.0, false),
            ("click_120bpm.aiff", 22_050, 3.0, false),
            ("click_120bpm.flac", 22_050, 3.0, true),
            ("click_120bpm.mp3", 22_050, 3.023_991, true),
            ("click_120bpm.ogg", 22_050, 3.0, true),
            ("click_120bpm.m4a", 22_050, 3.0, true),
            ("click_120bpm_alac.m4a", 22_050, 3.0, true),
            ("click_120bpm.opus", 48_000, 3.0065, true),
        ];

        for &(name, expected_sr, expected_dur, expect_tags) in cases {
            let decoded = decode_file(&fixture(name)).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(decoded.channels, 1, "{name}: channels");
            assert_eq!(decoded.sample_rate, expected_sr, "{name}: sample_rate");
            assert_eq!(
                decoded.samples.len(),
                decoded.frames * usize::from(decoded.channels),
                "{name}: sample count"
            );
            assert!(
                (decoded.metadata.duration_sec - expected_dur).abs() <= 0.010,
                "{name}: expected {expected_dur}s ± 10 ms, got {}",
                decoded.metadata.duration_sec
            );
            assert!(
                decoded.samples.iter().any(|s| s.abs() > 0.1),
                "{name}: decoded signal should not be silent"
            );
            if expect_tags {
                assert_eq!(
                    decoded.metadata.tags.title.as_deref(),
                    Some("Click 120 BPM"),
                    "{name}: title tag"
                );
                assert_eq!(
                    decoded.metadata.tags.artist.as_deref(),
                    Some("LWH Fixtures"),
                    "{name}: artist tag"
                );
            }
        }
    }

    #[test]
    fn ffmpeg_fallback_decodes_when_symphonia_cannot() {
        // Generate an AC-3 file if system ffmpeg is available (Symphonia does not support AC-3).
        let dir = tempfile::tempdir().unwrap();
        let ac3_path = dir.path().join("fallback.ac3");
        let status = Command::new("ffmpeg")
            .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
            .arg(fixture("click_120bpm.wav"))
            .args(["-ar", "44100", "-c:a", "ac3", "-b:a", "192k"])
            .arg(&ac3_path)
            .status();
        let Ok(status) = status else {
            // ffmpeg not installed in this environment; skip optional fallback test.
            return;
        };
        if !status.success() {
            return;
        }
        let decoded = decode_file(&ac3_path).unwrap();
        assert_eq!(decoded.sample_rate, 44_100);
        assert!((decoded.metadata.duration_sec - 3.0).abs() <= 0.05);
    }

    #[test]
    fn decodes_wave_format_extensible_24bit_stereo() {
        // Minimal valid WAVE_FORMAT_EXTENSIBLE (tag 0xFFFE) 24-bit stereo WAV, 4 frames.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("extensible.wav");
        let frames: u32 = 4;
        let channels: u16 = 2;
        let sample_rate: u32 = 44_100;
        let bytes_per_sample: u16 = 3;
        let block_align = channels * bytes_per_sample;
        let byte_rate = sample_rate * u32::from(block_align);
        let data_size = frames * u32::from(block_align);
        let fmt_chunk_size: u32 = 40;
        let riff_size: u32 = 4 + (8 + fmt_chunk_size) + (8 + data_size);

        let mut buf = Vec::new();
        buf.extend_from_slice(b"RIFF");
        buf.extend_from_slice(&riff_size.to_le_bytes());
        buf.extend_from_slice(b"WAVE");
        buf.extend_from_slice(b"fmt ");
        buf.extend_from_slice(&fmt_chunk_size.to_le_bytes());
        buf.extend_from_slice(&0xFFFEu16.to_le_bytes()); // WAVE_FORMAT_EXTENSIBLE
        buf.extend_from_slice(&channels.to_le_bytes());
        buf.extend_from_slice(&sample_rate.to_le_bytes());
        buf.extend_from_slice(&byte_rate.to_le_bytes());
        buf.extend_from_slice(&block_align.to_le_bytes());
        buf.extend_from_slice(&24u16.to_le_bytes()); // bits per sample
        buf.extend_from_slice(&22u16.to_le_bytes()); // cbSize
        buf.extend_from_slice(&24u16.to_le_bytes()); // valid bits per sample
        buf.extend_from_slice(&3u32.to_le_bytes()); // channel mask: FL | FR
        // KSDATAFORMAT_SUBTYPE_PCM: 00000001-0000-0010-8000-00aa00389b71
        buf.extend_from_slice(&[
            0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xAA, 0x00, 0x38,
            0x9B, 0x71,
        ]);
        buf.extend_from_slice(b"data");
        buf.extend_from_slice(&data_size.to_le_bytes());
        // 4 stereo frames of 24-bit samples (0x400000 ≈ +0.5, -0x400000 ≈ -0.5)
        for _ in 0..frames {
            buf.extend_from_slice(&[0x00, 0x00, 0x40]); // L = +0.5
            buf.extend_from_slice(&[0x00, 0x00, 0xC0]); // R = -0.5
        }
        std::fs::write(&path, buf).unwrap();

        let decoded = decode_file(&path).unwrap();
        assert_eq!(decoded.sample_rate, 44_100);
        assert_eq!(decoded.channels, 2);
        assert_eq!(decoded.frames, 4);
        assert!((decoded.samples[0] - 0.5).abs() < 0.01);
        assert!((decoded.samples[1] + 0.5).abs() < 0.01);
    }

    #[test]
    fn corrupt_and_missing_files_return_expected_error_codes() {
        let missing = decode_file(Path::new("nonexistent_beat_xyz.mp3")).unwrap_err();
        assert_eq!(missing.code(), crate::ErrorCode::NotFound);

        let dir = tempfile::tempdir().unwrap();
        let corrupt = dir.path().join("broken.mp3");
        std::fs::write(&corrupt, b"definitely not valid audio bytes").unwrap();
        let err = decode_file(&corrupt).unwrap_err();
        assert!(
            matches!(
                err.code(),
                crate::ErrorCode::UnsupportedFormat | crate::ErrorCode::CorruptFile
            ),
            "unexpected code: {}",
            err.code()
        );
    }

    #[test]
    fn cancellation_aborts_decoding() {
        let cancel = AtomicBool::new(true);
        let err = decode_file_with_progress(&fixture("click_120bpm.wav"), &cancel, &mut |_| {})
            .unwrap_err();
        assert_eq!(err.code(), crate::ErrorCode::Cancelled);
    }

    #[test]
    fn recognizes_supported_extensions_case_insensitively() {
        assert!(is_supported_audio_extension(Path::new("Beat.MP3")));
        assert!(is_supported_audio_extension(Path::new("song.Opus")));
        assert!(is_supported_audio_extension(Path::new("track.AIF")));
        assert!(!is_supported_audio_extension(Path::new("lyrics.txt")));
        assert!(!is_supported_audio_extension(Path::new("noext")));
    }
}
