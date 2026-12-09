//! Pure, allocation-free audio rendering state machine (plan S03).
//!
//! Kept independent of `cpal` so loop accuracy, fade ramps and seek
//! crossfades can be tested deterministically without audio hardware.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use specta::Type;

const RAMP_DURATION_SEC: f64 = 0.005;

/// Resampled and channel-adapted PCM buffer ready for real-time playback.
#[derive(Debug, Clone)]
pub struct PlaybackBuffer {
    /// Interleaved `f32` samples matching the active output stream format.
    pub samples: Arc<[f32]>,
    /// Stream sample rate in Hz.
    pub sample_rate: u32,
    /// Stream channel count.
    pub channels: u16,
    /// Total frames (`samples.len() / channels`).
    pub frames: usize,
}

impl PlaybackBuffer {
    /// Builds a [`PlaybackBuffer`] from interleaved samples.
    pub fn new(samples: Vec<f32>, sample_rate: u32, channels: u16) -> Self {
        let ch = usize::from(channels.max(1));
        let frames = samples.len() / ch;
        Self {
            samples: Arc::from(samples),
            sample_rate,
            channels,
            frames,
        }
    }
}

/// High-level playback transport state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum PlaybackState {
    /// No audio is loaded.
    #[default]
    Stopped,
    /// Audio is actively playing.
    Playing,
    /// Audio is loaded and paused (or reached the end).
    Paused,
}

/// Loop region in seconds.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LoopRange {
    /// Loop start in seconds.
    pub start_sec: f64,
    /// Loop end in seconds.
    pub end_sec: f64,
    /// Whether looping is active.
    pub enabled: bool,
}

/// Snapshot of playback state streamed to the frontend (~30 Hz while playing,
/// immediately on state changes).
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackStatus {
    /// Current transport state.
    pub state: PlaybackState,
    /// Current playhead position in seconds.
    pub position_sec: f64,
    /// Total track duration in seconds (`0` when stopped).
    pub duration_sec: f64,
    /// Active loop settings.
    pub r#loop: LoopRange,
}

/// Lock-free commands sent from the control side into the audio callback.
#[derive(Debug)]
pub enum RenderCommand {
    /// Swap in a newly decoded/resampled playback buffer.
    LoadBuffer(Option<Arc<PlaybackBuffer>>),
    /// Start or resume playback (with 5-ms fade-in).
    Play,
    /// Pause playback (with 5-ms fade-out).
    Pause,
    /// Seek to an absolute time in seconds (5-ms crossfade if playing).
    SeekSec(f64),
    /// Update loop start/end (seconds) and active flag.
    SetLoop(LoopRange),
    /// Set relative playback volume (`0.0..=1.0`).
    SetVolume(f32),
}

#[derive(Debug, Clone, Copy)]
struct Crossfade {
    old_frame: usize,
    elapsed: usize,
    total: usize,
}

/// Real-time audio renderer. Zero heap allocations, zero locks and zero
/// deallocations during [`AudioRenderer::render`].
#[derive(Debug)]
pub struct AudioRenderer {
    buffer: Option<Arc<PlaybackBuffer>>,
    sample_rate: u32,
    channels: u16,
    ramp_frames: usize,
    playing: bool,
    frame_pos: usize,
    gain: f32,
    volume: f32,
    target_volume: f32,
    loop_range: LoopRange,
    loop_start_frame: usize,
    loop_end_frame: usize,
    xfade: Option<Crossfade>,
    loop_in_fade: Option<(usize, usize)>,
}

impl AudioRenderer {
    /// Creates a silent renderer for a stream running at `sample_rate` and `channels`.
    pub fn new(sample_rate: u32, channels: u16) -> Self {
        let rate = sample_rate.max(1);
        let ramp_frames = ((f64::from(rate) * RAMP_DURATION_SEC).ceil() as usize).max(1);
        Self {
            buffer: None,
            sample_rate: rate,
            channels: channels.max(1),
            ramp_frames,
            playing: false,
            frame_pos: 0,
            gain: 0.0,
            volume: 1.0,
            target_volume: 1.0,
            loop_range: LoopRange::default(),
            loop_start_frame: 0,
            loop_end_frame: 0,
            xfade: None,
            loop_in_fade: None,
        }
    }

    /// Reconfigures output format (after stream rebuild); preserves position and loop.
    pub fn reconfigure(&mut self, sample_rate: u32, channels: u16) {
        let old_pos_sec = self.position_sec();
        self.sample_rate = sample_rate.max(1);
        self.channels = channels.max(1);
        self.ramp_frames =
            ((f64::from(self.sample_rate) * RAMP_DURATION_SEC).ceil() as usize).max(1);
        self.xfade = None;
        self.loop_in_fade = None;
        self.recompute_loop_frames();
        self.frame_pos = self.sec_to_frame(old_pos_sec);
    }

    /// Applies one control command. If a buffer is replaced, returns the old
    /// `Arc<PlaybackBuffer>` so the caller can retire it off the audio thread.
    pub fn apply_command(&mut self, cmd: RenderCommand) -> Option<Arc<PlaybackBuffer>> {
        match cmd {
            RenderCommand::LoadBuffer(next) => {
                let prev = self.buffer.take();
                self.buffer = next;
                self.playing = false;
                self.frame_pos = 0;
                self.gain = 0.0;
                self.xfade = None;
                self.loop_in_fade = None;
                self.recompute_loop_frames();
                prev
            }
            RenderCommand::Play => {
                if let Some(buf) = &self.buffer
                    && buf.frames > 0
                {
                    if self.frame_pos >= buf.frames {
                        self.frame_pos = 0;
                    }
                    self.playing = true;
                }
                None
            }
            RenderCommand::Pause => {
                self.playing = false;
                None
            }
            RenderCommand::SeekSec(sec) => {
                let target = self.sec_to_frame(sec);
                if (self.playing || self.gain > 0.0)
                    && self.buffer.is_some()
                    && target != self.frame_pos
                {
                    self.xfade = Some(Crossfade {
                        old_frame: self.frame_pos,
                        elapsed: 0,
                        total: self.ramp_frames,
                    });
                }
                self.frame_pos = target;
                self.loop_in_fade = None;
                None
            }
            RenderCommand::SetLoop(range) => {
                self.loop_range = range;
                self.recompute_loop_frames();
                None
            }
            RenderCommand::SetVolume(vol) => {
                let clamped = if vol.is_finite() {
                    vol.clamp(0.0, 1.0)
                } else {
                    1.0
                };
                self.target_volume = clamped;
                if !self.playing && self.gain <= 0.0 {
                    self.volume = clamped;
                }
                None
            }
        }
    }

    /// Current transport state.
    pub fn state(&self) -> PlaybackState {
        if self.buffer.is_none() {
            PlaybackState::Stopped
        } else if self.playing {
            PlaybackState::Playing
        } else {
            PlaybackState::Paused
        }
    }

    /// Current playhead frame index.
    pub fn frame_pos(&self) -> usize {
        self.frame_pos
    }

    /// Current playhead position in seconds.
    pub fn position_sec(&self) -> f64 {
        self.frame_pos as f64 / f64::from(self.sample_rate)
    }

    /// Duration of the loaded buffer in seconds (`0.0` if none).
    pub fn duration_sec(&self) -> f64 {
        self.buffer
            .as_ref()
            .map_or(0.0, |b| b.frames as f64 / f64::from(self.sample_rate))
    }

    /// Current loop settings.
    pub fn loop_range(&self) -> LoopRange {
        self.loop_range
    }

    /// Snapshot of current playback status.
    pub fn status(&self) -> PlaybackStatus {
        PlaybackStatus {
            state: self.state(),
            position_sec: self.position_sec(),
            duration_sec: self.duration_sec(),
            r#loop: self.loop_range,
        }
    }

    fn sec_to_frame(&self, sec: f64) -> usize {
        let max_frames = self.buffer.as_ref().map_or(0, |b| b.frames);
        if !sec.is_finite() || sec <= 0.0 || max_frames == 0 {
            return 0;
        }
        let frame = (sec * f64::from(self.sample_rate)).round() as usize;
        frame.min(max_frames)
    }

    fn recompute_loop_frames(&mut self) {
        let total = self.buffer.as_ref().map_or(0, |b| b.frames);
        if total == 0
            || !self.loop_range.enabled
            || self.loop_range.end_sec <= self.loop_range.start_sec
        {
            self.loop_start_frame = 0;
            self.loop_end_frame = 0;
            return;
        }
        let start = self.sec_to_frame(self.loop_range.start_sec);
        let end = self.sec_to_frame(self.loop_range.end_sec);
        if end > start {
            self.loop_start_frame = start;
            self.loop_end_frame = end;
        } else {
            self.loop_start_frame = 0;
            self.loop_end_frame = 0;
        }
    }

    fn active_loop(&self) -> Option<(usize, usize)> {
        if self.loop_range.enabled && self.loop_end_frame > self.loop_start_frame {
            Some((self.loop_start_frame, self.loop_end_frame))
        } else {
            None
        }
    }

    /// Renders interleaved audio samples into `out`.
    pub fn render(&mut self, out: &mut [f32]) {
        let ch = usize::from(self.channels);
        if ch == 0 || out.is_empty() {
            return;
        }
        let Some(buf) = self.buffer.as_ref() else {
            out.fill(0.0);
            return;
        };
        if buf.frames == 0 || usize::from(buf.channels) != ch {
            out.fill(0.0);
            return;
        }

        let out_frames = out.len() / ch;
        let gain_step = 1.0 / self.ramp_frames as f32;
        let active_loop = self.active_loop();

        for frame_idx in 0..out_frames {
            // Smooth volume changes without zipper noise.
            let vol_delta = self.target_volume - self.volume;
            if vol_delta.abs() <= gain_step {
                self.volume = self.target_volume;
            } else {
                self.volume += vol_delta.signum() * gain_step;
            }

            // Smooth play/pause envelope (5-ms ramp).
            let target_gain = if self.playing { 1.0 } else { 0.0 };
            let gain_delta = target_gain - self.gain;
            if gain_delta.abs() <= gain_step {
                self.gain = target_gain;
            } else {
                self.gain += gain_delta.signum() * gain_step;
            }

            let out_slice = &mut out[frame_idx * ch..(frame_idx + 1) * ch];

            if !self.playing && self.gain <= 0.0 {
                self.xfade = None;
                self.loop_in_fade = None;
                out_slice.fill(0.0);
                continue;
            }

            // Handle loop wrapping and end-of-track transitions cleanly.
            if let Some((loop_start, loop_end)) = active_loop
                && self.frame_pos >= loop_end
            {
                let loop_len = loop_end - loop_start;
                if self.frame_pos == loop_end {
                    if loop_end < buf.frames {
                        // Crossfade tail past loop_end into loop_start; loop period stays exact.
                        let fade_len = self.ramp_frames.min(loop_len / 2).max(1);
                        self.xfade = Some(Crossfade {
                            old_frame: loop_end,
                            elapsed: 0,
                            total: fade_len,
                        });
                    } else {
                        let fade_len = self.ramp_frames.min(loop_len / 4).max(1);
                        self.loop_in_fade = Some((0, fade_len));
                    }
                    self.frame_pos = loop_start;
                } else {
                    // Playhead was past loop_end when loop was activated.
                    let offset = (self.frame_pos - loop_start) % loop_len;
                    let target = loop_start + offset;
                    if self.playing {
                        self.xfade = Some(Crossfade {
                            old_frame: self.frame_pos,
                            elapsed: 0,
                            total: self.ramp_frames,
                        });
                    }
                    self.frame_pos = target;
                }
            } else if self.frame_pos >= buf.frames {
                self.playing = false;
                self.gain = 0.0;
                self.xfade = None;
                self.loop_in_fade = None;
                self.frame_pos = buf.frames;
                out_slice.fill(0.0);
                continue;
            }

            let mut loop_env = 1.0f32;
            if let Some((loop_start, loop_end)) = active_loop
                && loop_end == buf.frames
            {
                let loop_len = loop_end - loop_start;
                let fade_len = self.ramp_frames.min(loop_len / 4).max(1);
                let dist_to_end = loop_end.saturating_sub(self.frame_pos);
                if dist_to_end <= fade_len {
                    loop_env = loop_env.min(dist_to_end as f32 / fade_len as f32);
                }
            }
            if let Some((elapsed, total)) = self.loop_in_fade {
                let in_env = (elapsed + 1) as f32 / total as f32;
                loop_env = loop_env.min(in_env.min(1.0));
                if elapsed + 1 >= total {
                    self.loop_in_fade = None;
                } else {
                    self.loop_in_fade = Some((elapsed + 1, total));
                }
            }

            let cur_offset = self.frame_pos * ch;
            let amp = self.gain * self.volume;

            if let Some(mut xf) = self.xfade {
                let t = (xf.elapsed + 1) as f32 / xf.total as f32;
                let old_weight = (1.0 - t).max(0.0);
                let new_weight = t.min(1.0);
                let old_offset = xf.old_frame * ch;

                for c in 0..ch {
                    let old_s = if xf.old_frame < buf.frames {
                        buf.samples[old_offset + c]
                    } else {
                        0.0
                    };
                    let new_s = buf.samples[cur_offset + c] * loop_env;
                    out_slice[c] = (old_s * old_weight + new_s * new_weight) * amp;
                }

                xf.old_frame = (xf.old_frame + 1).min(buf.frames);
                xf.elapsed += 1;
                if xf.elapsed >= xf.total {
                    self.xfade = None;
                } else {
                    self.xfade = Some(xf);
                }
            } else {
                for c in 0..ch {
                    out_slice[c] = buf.samples[cur_offset + c] * loop_env * amp;
                }
            }

            self.frame_pos += 1;

            if let Some((loop_start, loop_end)) = active_loop
                && self.frame_pos == loop_end
            {
                let loop_len = loop_end - loop_start;
                if loop_end < buf.frames {
                    let fade_len = self.ramp_frames.min(loop_len / 2).max(1);
                    self.xfade = Some(Crossfade {
                        old_frame: loop_end,
                        elapsed: 0,
                        total: fade_len,
                    });
                } else {
                    let fade_len = self.ramp_frames.min(loop_len / 4).max(1);
                    self.loop_in_fade = Some((0, fade_len));
                }
                self.frame_pos = loop_start;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dc_buffer(
        sample_rate: u32,
        channels: u16,
        frames: usize,
        value: f32,
    ) -> Arc<PlaybackBuffer> {
        Arc::new(PlaybackBuffer::new(
            vec![value; frames * usize::from(channels)],
            sample_rate,
            channels,
        ))
    }

    #[test]
    fn play_and_pause_use_smooth_5ms_ramps_and_stop_at_end() {
        let sr = 1000; // 5 ms = 5 frames
        let mut r = AudioRenderer::new(sr, 1);
        assert_eq!(r.state(), PlaybackState::Stopped);

        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(sr, 1, 50, 1.0))));
        assert_eq!(r.state(), PlaybackState::Paused);

        r.apply_command(RenderCommand::Play);
        assert_eq!(r.state(), PlaybackState::Playing);

        let mut out = vec![0.0f32; 10];
        r.render(&mut out);
        // First 5 frames ramp smoothly from 0.2 -> 1.0 (never jumping straight to 1.0)
        assert!((out[0] - 0.2).abs() < 1e-5);
        assert!((out[4] - 1.0).abs() < 1e-5);
        assert!((out[9] - 1.0).abs() < 1e-5);

        r.apply_command(RenderCommand::Pause);
        assert_eq!(r.state(), PlaybackState::Paused);
        let mut fade_out = vec![0.0f32; 10];
        r.render(&mut fade_out);
        assert!((fade_out[0] - 0.8).abs() < 1e-5);
        assert!((fade_out[4] - 0.0).abs() < 1e-5);
        assert!((fade_out[9] - 0.0).abs() < 1e-5);
    }

    #[test]
    fn track_stops_cleanly_at_end_and_restarts_on_play() {
        let sr = 1000;
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(sr, 1, 10, 0.5))));
        r.apply_command(RenderCommand::Play);

        let mut out = vec![0.0f32; 20];
        r.render(&mut out);
        assert_eq!(r.state(), PlaybackState::Paused);
        assert_eq!(r.frame_pos(), 10);
        assert_eq!(&out[10..], &[0.0; 10]);

        r.apply_command(RenderCommand::Play);
        assert_eq!(r.state(), PlaybackState::Playing);
        let mut restart = vec![0.0f32; 2];
        r.render(&mut restart);
        assert_eq!(r.frame_pos(), 2);
    }

    #[test]
    fn loop_is_sample_accurate_and_crossfades_without_step_click() {
        let sr = 1000; // 5 ms = 5 frames
        // Distinct values: loop region [10..30) = +1.0, tail [30..40) = +1.0, before 10 = -1.0
        // Actually make [10..20) = 0.0, [20..40) = 1.0 so we observe exact crossfade at boundary 30
        let mut samples = vec![0.0f32; 50];
        for s in &mut samples[20..40] {
            *s = 1.0;
        }
        let buf = Arc::new(PlaybackBuffer::new(samples, sr, 1));
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(buf)));
        r.apply_command(RenderCommand::SetLoop(LoopRange {
            start_sec: 0.010, // frame 10
            end_sec: 0.030,   // frame 30 (loop length = 20 frames)
            enabled: true,
        }));
        r.apply_command(RenderCommand::SeekSec(0.010));
        r.apply_command(RenderCommand::Play);

        // Render 40 frames (2 full loops of 20 frames)
        let mut out = vec![0.0f32; 40];
        r.render(&mut out);
        // After 40 frames starting at 10 with loop length 20, cursor must be at 10 again!
        assert_eq!(r.frame_pos(), 10);

        // At frame 19 (last sample before wrap, buffer[29] = 1.0), output is 1.0.
        // At frame 20 (first sample of 2nd loop, buffer[10] = 0.0, tail buffer[30] = 1.0),
        // crossfade keeps output smooth (~0.8) instead of jumping 1.0 -> 0.0!
        assert!(out[19] > 0.99);
        assert!(
            (out[19] - out[20]).abs() < 0.25,
            "expected smooth crossfade across loop boundary, got {} -> {}",
            out[19],
            out[20]
        );
        // After 5 ms crossfade, settled back into loop_start (0.0)
        assert!(out[25].abs() < 1e-5);
    }

    #[test]
    fn seek_while_playing_crossfades_without_abrupt_jump() {
        let sr = 1000;
        let mut samples = vec![1.0f32; 100];
        for s in &mut samples[50..100] {
            *s = -1.0;
        }
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(Arc::new(
            PlaybackBuffer::new(samples, sr, 1),
        ))));
        r.apply_command(RenderCommand::Play);

        let mut warmup = vec![0.0f32; 10];
        r.render(&mut warmup);
        assert!((warmup[9] - 1.0).abs() < 1e-5);

        r.apply_command(RenderCommand::SeekSec(0.050));
        let mut after_seek = vec![0.0f32; 8];
        r.render(&mut after_seek);
        // First sample blends 80% old (+1.0) and 20% new (-1.0) = +0.6 (step 0.4 instead of 2.0)
        assert!((after_seek[0] - 0.6).abs() < 1e-4, "got {}", after_seek[0]);
        assert!((after_seek[4] + 1.0).abs() < 1e-4, "got {}", after_seek[4]);
    }
}
