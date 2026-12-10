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
    /// Remaining count-in time in seconds while the engine clicks in before
    /// the music starts (`0` = no count-in running, plan S08). The position
    /// stays at the target until the count-in ends.
    pub count_in_sec: f64,
}

/// One constant-tempo stretch of the metronome grid (plan S06b).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EngineTempoSegment {
    /// 0-based index of the first bar played at this tempo.
    pub start_bar: u32,
    /// Beats per minute inside this segment (counts `beat_unit` beats).
    pub bpm: f64,
    /// Downbeat time of `start_bar` in seconds.
    pub start_sec: f64,
}

/// Musical grid parameters the metronome clicks are derived from (plan S05,
/// variable tempo via `tempo_segments`, S06b).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EngineGrid {
    /// Beats per minute (counts `beat_unit` beats) of the first segment.
    pub bpm: f64,
    /// Beats (numerator) per bar.
    pub beats_per_bar: u32,
    /// Beat unit (denominator: 2, 4 or 8).
    pub beat_unit: u32,
    /// Position of the first downbeat in seconds.
    pub first_downbeat_sec: f64,
    /// Tempo segments; empty means constant tempo at `bpm`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tempo_segments: Vec<EngineTempoSegment>,
}

impl EngineGrid {
    /// Seconds per beat unit of the first segment (`bpm` counts beat units).
    pub fn beat_sec(&self) -> f64 {
        if self.bpm > 0.0 && self.beat_unit > 0 {
            60.0 / self.bpm
        } else {
            0.0
        }
    }

    /// Effective segments (a synthetic constant segment when empty).
    pub fn segments(&self) -> Vec<EngineTempoSegment> {
        if self.tempo_segments.is_empty() {
            vec![EngineTempoSegment {
                start_bar: 0,
                bpm: self.bpm,
                start_sec: self.first_downbeat_sec,
            }]
        } else {
            self.tempo_segments.clone()
        }
    }
}

impl From<&lwh_core::project::Grid> for EngineGrid {
    fn from(grid: &lwh_core::project::Grid) -> Self {
        Self {
            bpm: grid.bpm,
            beats_per_bar: grid.beats_per_bar,
            beat_unit: grid.beat_unit,
            first_downbeat_sec: grid.first_downbeat_sec,
            tempo_segments: grid
                .tempo_segments
                .iter()
                .map(|s| EngineTempoSegment {
                    start_bar: s.start_bar,
                    bpm: s.bpm,
                    start_sec: s.start_sec,
                })
                .collect(),
        }
    }
}

/// Metronome on/off and its own relative volume (`0.0..=1.0`, plan S05).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MetronomeSettings {
    /// Whether clicks are mixed into playback.
    pub enabled: bool,
    /// Relative metronome volume (`0.0..=1.0`).
    pub volume: f32,
}

impl Default for MetronomeSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            volume: 0.7,
        }
    }
}

/// A count-in before playback starts (plan S08): `beats` clicks spaced
/// `beat_frames` apart, then the music starts exactly at the playhead.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CountInPlan {
    /// Length of the whole count-in in frames (`beats × beat_frames`, rounded).
    pub total_frames: usize,
    /// Distance between two count-in clicks in frames (fractional).
    pub beat_frames: f64,
    /// Number of clicks (`bars × beats_per_bar`).
    pub beats: u32,
    /// Beats per bar: the first beat of each bar is accented.
    pub beats_per_bar: u32,
}

/// Plans a count-in of `bars` bars before `position_sec`, using the tempo of
/// the segment that plays at the target (tempo maps, S06b). `None` when there
/// is nothing to count (no bars, invalid grid).
pub fn count_in_plan(
    grid: &EngineGrid,
    position_sec: f64,
    bars: u32,
    sample_rate: u32,
) -> Option<CountInPlan> {
    if bars == 0 || grid.beats_per_bar == 0 || sample_rate == 0 {
        return None;
    }
    let segments = grid.segments();
    let segment = segments
        .iter()
        .rev()
        .find(|s| s.start_sec <= position_sec)
        .or_else(|| segments.first())?;
    if !segment.bpm.is_finite() || segment.bpm <= 0.0 {
        return None;
    }
    let beat_frames = 60.0 / segment.bpm * f64::from(sample_rate);
    let beats = bars.saturating_mul(grid.beats_per_bar);
    Some(CountInPlan {
        total_frames: (beat_frames * f64::from(beats)).round() as usize,
        beat_frames,
        beats,
        beats_per_bar: grid.beats_per_bar,
    })
}

/// Progress of a running count-in inside the renderer.
#[derive(Debug, Clone, Copy)]
struct CountInState {
    plan: CountInPlan,
    elapsed: usize,
    next_beat: u32,
}

/// Mixes all sounding click voices for one frame (`None` when silent).
fn next_click_sample(voices: &mut [ClickVoice], normal: &[f32], accent: &[f32]) -> Option<f32> {
    let mut mix = 0.0f32;
    let mut any = false;
    for voice in voices.iter_mut() {
        if !voice.active {
            continue;
        }
        let samples = if voice.accent { accent } else { normal };
        if voice.offset < samples.len() {
            mix += samples[voice.offset];
            any = true;
            voice.offset += 1;
            if voice.offset >= samples.len() {
                voice.active = false;
            }
        } else {
            voice.active = false;
        }
    }
    any.then_some(mix)
}

/// Starts a click in a free voice (or steals the first one).
fn trigger_click(voices: &mut [ClickVoice], accent: bool) {
    let slot = voices.iter().position(|v| !v.active).unwrap_or(0);
    if let Some(voice) = voices.get_mut(slot) {
        *voice = ClickVoice {
            offset: 0,
            accent,
            active: true,
        };
    }
}

/// One scheduled metronome click at an absolute buffer frame.
#[derive(Debug, Clone, Copy)]
struct ClickEvent {
    frame: usize,
    accent: bool,
}

/// A currently sounding click (fixed pool, no allocation in the callback).
#[derive(Debug, Clone, Copy)]
struct ClickVoice {
    offset: usize,
    accent: bool,
    active: bool,
}

/// Builds (normal, accent) click waveforms for `sample_rate`.
fn build_clicks(sample_rate: u32) -> (Vec<f32>, Vec<f32>) {
    let len = ((CLICK_DURATION_SEC * f64::from(sample_rate.max(1))).round() as usize).max(1);
    let make = |freq: f64, amp: f32| -> Vec<f32> {
        (0..len)
            .map(|i| {
                let t = i as f64 / f64::from(sample_rate.max(1));
                (2.0 * std::f64::consts::PI * freq * t).sin() as f32
                    * (-t * 90.0).exp() as f32
                    * amp
            })
            .collect()
    };
    (make(CLICK_NORMAL_FREQ, 0.55), make(CLICK_ACCENT_FREQ, 0.9))
}

const CLICK_VOICES: usize = 4;
const CLICK_DURATION_SEC: f64 = 0.06;
const CLICK_NORMAL_FREQ: f64 = 1_000.0;
const CLICK_ACCENT_FREQ: f64 = 1_800.0;

/// One scratch take mixed over the beat (plan S13). The buffer is already
/// resampled and channel-adapted to the output stream; `audible` folds the
/// mute/solo state in on the control side (`lwh_core::audio::audible_flags`).
#[derive(Debug, Clone)]
pub struct TakeMixBuffer {
    /// Take samples at the output sample rate.
    pub buffer: Arc<PlaybackBuffer>,
    /// Start frame of the take on the timeline (at the output rate).
    pub start_frame: usize,
    /// Relative take volume (`0.0..=1.0`).
    pub gain: f32,
    /// Whether the take currently sounds (mute/solo resolved).
    pub audible: bool,
}

impl TakeMixBuffer {
    /// Builds a take layer from timeline seconds at `sample_rate`.
    pub fn new(
        buffer: Arc<PlaybackBuffer>,
        start_sec: f64,
        sample_rate: u32,
        gain: f32,
        audible: bool,
    ) -> Self {
        let start_frame = if start_sec.is_finite() && start_sec > 0.0 {
            (start_sec * f64::from(sample_rate.max(1))).round() as usize
        } else {
            0
        };
        Self {
            buffer,
            start_frame,
            gain: if gain.is_finite() {
                gain.clamp(0.0, 1.0)
            } else {
                1.0
            },
            audible,
        }
    }

    /// Sample of channel `c` at timeline `frame` (`None` outside the take).
    fn sample_at(&self, frame: usize, channel: usize) -> Option<f32> {
        if !self.audible || self.gain <= 0.0 {
            return None;
        }
        let rel = frame.checked_sub(self.start_frame)?;
        if rel >= self.buffer.frames {
            return None;
        }
        let offset = rel * usize::from(self.buffer.channels) + channel;
        self.buffer.samples.get(offset).copied()
    }
}

/// Lock-free commands sent from the control side into the audio callback.
#[derive(Debug)]
pub enum RenderCommand {
    /// Swap in a newly decoded/resampled playback buffer.
    LoadBuffer(Option<Arc<PlaybackBuffer>>),
    /// Start or resume playback (with 5-ms fade-in).
    Play,
    /// Count in (clicks only), then start playback exactly at the playhead.
    PlayCountIn(CountInPlan),
    /// Pause playback (with 5-ms fade-out).
    Pause,
    /// Seek to an absolute time in seconds (5-ms crossfade if playing).
    SeekSec(f64),
    /// Update loop start/end (seconds) and active flag.
    SetLoop(LoopRange),
    /// Set relative playback volume (`0.0..=1.0`).
    SetVolume(f32),
    /// Set (or clear) the musical grid the metronome clicks follow.
    SetGrid(Option<EngineGrid>),
    /// Enable/disable the metronome and set its volume.
    SetMetronome(MetronomeSettings),
    /// Replace the scratch-take layers mixed over the beat (plan S13).
    SetTakes(Vec<TakeMixBuffer>),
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
    grid: Option<EngineGrid>,
    metronome: MetronomeSettings,
    click_events: Vec<ClickEvent>,
    click_idx: usize,
    click_normal: Vec<f32>,
    click_accent: Vec<f32>,
    voices: [ClickVoice; CLICK_VOICES],
    count_in: Option<CountInState>,
    takes: Vec<TakeMixBuffer>,
}

impl AudioRenderer {
    /// Creates a silent renderer for a stream running at `sample_rate` and `channels`.
    pub fn new(sample_rate: u32, channels: u16) -> Self {
        let rate = sample_rate.max(1);
        let ramp_frames = ((f64::from(rate) * RAMP_DURATION_SEC).ceil() as usize).max(1);
        let (click_normal, click_accent) = build_clicks(rate);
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
            grid: None,
            metronome: MetronomeSettings::default(),
            click_events: Vec::new(),
            click_idx: 0,
            click_normal,
            click_accent,
            voices: [ClickVoice {
                offset: 0,
                accent: false,
                active: false,
            }; CLICK_VOICES],
            count_in: None,
            takes: Vec::new(),
        }
    }

    /// Builds the normal/accent click waveforms for a sample rate (60 ms decay).
    fn rebuild_click_samples(&mut self) {
        let (normal, accent) = build_clicks(self.sample_rate);
        self.click_normal = normal;
        self.click_accent = accent;
    }

    /// Rebuilds scheduled click events from the current grid + buffer length
    /// and re-aims the event cursor at the current playhead frame.
    fn rebuild_click_events(&mut self) {
        self.click_events.clear();
        self.voices.iter_mut().for_each(|v| v.active = false);
        if let (Some(grid), Some(buf)) = (&self.grid, self.buffer.as_ref())
            && grid.beats_per_bar > 0
            && buf.frames > 0
        {
            let sr = f64::from(self.sample_rate);
            let duration_sec = buf.frames as f64 / sr;
            let segments = grid.segments();
            let mut total = 0usize;
            for (i, seg) in segments.iter().enumerate() {
                if seg.bpm <= 0.0 {
                    continue;
                }
                let beat_sec = 60.0 / seg.bpm;
                let seg_end = segments
                    .get(i + 1)
                    .map_or(duration_sec, |next| next.start_sec);
                let mut j: usize = 0;
                loop {
                    let sec = seg.start_sec + j as f64 * beat_sec;
                    if sec >= seg_end || sec >= duration_sec {
                        break;
                    }
                    if sec >= 0.0 {
                        let frame = (sec * sr).round() as usize;
                        if frame < buf.frames {
                            self.click_events.push(ClickEvent {
                                frame,
                                accent: j.is_multiple_of(grid.beats_per_bar as usize),
                            });
                        }
                    }
                    j += 1;
                    total += 1;
                    if total > 1_000_000 {
                        break;
                    }
                }
                if total > 1_000_000 {
                    break;
                }
            }
        }
        self.sync_click_idx();
    }

    /// Points the event cursor at the first click at or after `frame_pos`.
    fn sync_click_idx(&mut self) {
        self.click_idx = self
            .click_events
            .partition_point(|e| e.frame < self.frame_pos);
    }

    /// Current metronome settings.
    pub fn metronome(&self) -> MetronomeSettings {
        self.metronome
    }

    /// Current engine grid, if any.
    pub fn grid(&self) -> Option<EngineGrid> {
        self.grid.clone()
    }

    /// Reconfigures output format (after stream rebuild); preserves position and loop.
    pub fn reconfigure(&mut self, sample_rate: u32, channels: u16) {
        let old_pos_sec = self.position_sec();
        let old_rate = f64::from(self.sample_rate.max(1));
        for take in &mut self.takes {
            take.start_frame = (take.start_frame as f64 * f64::from(sample_rate.max(1)) / old_rate)
                .round() as usize;
        }
        self.sample_rate = sample_rate.max(1);
        self.channels = channels.max(1);
        self.ramp_frames =
            ((f64::from(self.sample_rate) * RAMP_DURATION_SEC).ceil() as usize).max(1);
        self.xfade = None;
        self.loop_in_fade = None;
        self.recompute_loop_frames();
        self.frame_pos = self.sec_to_frame(old_pos_sec);
        self.rebuild_click_samples();
        self.rebuild_click_events();
    }

    /// Applies one control command. If a buffer is replaced, returns the old
    /// `Arc<PlaybackBuffer>` so the caller can retire it off the audio thread.
    pub fn apply_command(&mut self, cmd: RenderCommand) -> Option<Arc<PlaybackBuffer>> {
        match cmd {
            RenderCommand::LoadBuffer(next) => {
                let prev = self.buffer.take();
                self.buffer = next;
                self.playing = false;
                self.count_in = None;
                self.frame_pos = 0;
                self.gain = 0.0;
                self.xfade = None;
                self.loop_in_fade = None;
                self.recompute_loop_frames();
                self.rebuild_click_events();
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
            RenderCommand::PlayCountIn(plan) => {
                if let Some(buf) = &self.buffer
                    && buf.frames > 0
                    && !self.playing
                {
                    if self.frame_pos >= buf.frames {
                        self.frame_pos = 0;
                    }
                    self.voices.iter_mut().for_each(|v| v.active = false);
                    self.playing = true;
                    self.count_in = (plan.total_frames > 0).then_some(CountInState {
                        plan,
                        elapsed: 0,
                        next_beat: 0,
                    });
                }
                None
            }
            RenderCommand::Pause => {
                self.playing = false;
                self.count_in = None;
                self.voices.iter_mut().for_each(|v| v.active = false);
                None
            }
            RenderCommand::SeekSec(sec) => {
                let target = self.sec_to_frame(sec);
                if (self.playing || self.gain > 0.0)
                    && self.count_in.is_none()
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
                self.voices.iter_mut().for_each(|v| v.active = false);
                self.sync_click_idx();
                None
            }
            RenderCommand::SetLoop(range) => {
                self.loop_range = range;
                self.recompute_loop_frames();
                None
            }
            RenderCommand::SetGrid(grid) => {
                self.grid = grid;
                self.rebuild_click_events();
                None
            }
            RenderCommand::SetMetronome(settings) => {
                self.metronome = MetronomeSettings {
                    enabled: settings.enabled,
                    volume: if settings.volume.is_finite() {
                        settings.volume.clamp(0.0, 1.0)
                    } else {
                        0.7
                    },
                };
                if !self.metronome.enabled {
                    self.voices.iter_mut().for_each(|v| v.active = false);
                }
                None
            }
            RenderCommand::SetTakes(takes) => {
                self.takes = takes;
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

    /// Frames left in a running count-in (`0` when none).
    pub fn count_in_remaining_frames(&self) -> usize {
        self.count_in
            .map_or(0, |ci| ci.plan.total_frames.saturating_sub(ci.elapsed))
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
            count_in_sec: self.count_in_remaining_frames() as f64 / f64::from(self.sample_rate),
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

            // Smooth play/pause envelope (5-ms ramp); silent while counting in.
            let target_gain = if self.playing && self.count_in.is_none() {
                1.0
            } else {
                0.0
            };
            let gain_delta = target_gain - self.gain;
            if gain_delta.abs() <= gain_step {
                self.gain = target_gain;
            } else {
                self.gain += gain_delta.signum() * gain_step;
            }

            let out_slice = &mut out[frame_idx * ch..(frame_idx + 1) * ch];

            // Count-in: clicks only, the playhead waits at the target.
            if let Some(mut ci) = self.count_in {
                if ci.next_beat < ci.plan.beats {
                    let at = (f64::from(ci.next_beat) * ci.plan.beat_frames).round() as usize;
                    if ci.elapsed >= at {
                        let accent = ci.next_beat.is_multiple_of(ci.plan.beats_per_bar.max(1));
                        trigger_click(&mut self.voices, accent);
                        ci.next_beat += 1;
                    }
                }
                let click =
                    next_click_sample(&mut self.voices, &self.click_normal, &self.click_accent)
                        .map_or(0.0, |c| (c * self.metronome.volume).clamp(-1.0, 1.0));
                out_slice.fill(click);
                ci.elapsed += 1;
                self.count_in = (ci.elapsed < ci.plan.total_frames).then_some(ci);
                if self.count_in.is_none() {
                    // Clicks of the count-in must not ring into the music.
                    self.voices.iter_mut().for_each(|v| v.active = false);
                    self.click_idx = self
                        .click_events
                        .partition_point(|e| e.frame < self.frame_pos);
                }
                continue;
            }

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
                    self.click_idx = self
                        .click_events
                        .partition_point(|e| e.frame < self.frame_pos);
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
                    self.click_idx = self
                        .click_events
                        .partition_point(|e| e.frame < self.frame_pos);
                }
            } else if self.frame_pos >= buf.frames {
                self.playing = false;
                self.gain = 0.0;
                self.xfade = None;
                self.loop_in_fade = None;
                self.voices.iter_mut().for_each(|v| v.active = false);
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

            // Metronome: trigger clicks scheduled exactly at this frame.
            // (Inlined instead of method calls: `buf` borrows `self.buffer`
            // for the whole render pass, so `&mut self` methods cannot run.)
            if self.playing && self.metronome.enabled {
                while self.click_idx < self.click_events.len()
                    && self.click_events[self.click_idx].frame <= self.frame_pos
                {
                    let event = self.click_events[self.click_idx];
                    if event.frame == self.frame_pos {
                        trigger_click(&mut self.voices, event.accent);
                    }
                    self.click_idx += 1;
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
                // Takes follow the new (post-crossfade) frame (S13).
                for take in &self.takes {
                    if usize::from(take.buffer.channels) != ch {
                        continue;
                    }
                    for (c, out) in out_slice.iter_mut().enumerate() {
                        if let Some(s) = take.sample_at(self.frame_pos, c) {
                            *out += s * take.gain * new_weight * loop_env * amp;
                        }
                    }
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
                // Mix scratch takes over the beat (S13).
                for take in &self.takes {
                    if usize::from(take.buffer.channels) != ch {
                        continue;
                    }
                    for (c, out) in out_slice.iter_mut().enumerate() {
                        if let Some(s) = take.sample_at(self.frame_pos, c) {
                            *out += s * take.gain * loop_env * amp;
                        }
                    }
                }
            }

            // Mix any sounding metronome clicks (own volume, not the music gain).
            if self.metronome.enabled
                && self.metronome.volume > 0.0
                && let Some(click_mix) =
                    next_click_sample(&mut self.voices, &self.click_normal, &self.click_accent)
            {
                let scaled = click_mix * self.metronome.volume;
                for sample in out_slice.iter_mut().take(ch) {
                    *sample = (*sample + scaled).clamp(-1.0, 1.0);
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
                self.click_idx = self
                    .click_events
                    .partition_point(|e| e.frame < self.frame_pos);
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

    fn metronome_renderer(sr: u32, frames: usize) -> AudioRenderer {
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(Arc::new(
            PlaybackBuffer::new(vec![0.0f32; frames], sr, 1),
        ))));
        // 120 BPM, 4/4, first downbeat at frame 10 (sr=1000 → 10 ms);
        // beats every 500 frames, downbeats at 10, 2010, 4010, …
        r.apply_command(RenderCommand::SetGrid(Some(EngineGrid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.010,
            tempo_segments: vec![],
        })));
        r.apply_command(RenderCommand::SetMetronome(MetronomeSettings {
            enabled: true,
            volume: 1.0,
        }));
        r
    }

    fn window_max(out: &[f32], start: usize, len: usize) -> f32 {
        out[start..start + len]
            .iter()
            .fold(0.0f32, |m, v| m.max(v.abs()))
    }

    #[test]
    fn metronome_clicks_land_exactly_on_grid_frames() {
        // sr=8000: downbeat at frame 80 (10 ms), beats every 4000 frames
        // (0.5 s at 120 BPM), click length 480 frames (60 ms).
        let sr = 8000;
        let mut r = metronome_renderer(sr, 26000);
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 26000];
        r.render(&mut out);
        // Click waveform is 60 ms; the first samples of a sine burst are near
        // zero, so check the energy window starting at the grid frame.
        assert!(window_max(&out, 80, 480) > 0.1, "downbeat click missing");
        assert!(window_max(&out, 4080, 480) > 0.05, "beat 2 click missing");
        assert!(window_max(&out, 8080, 480) > 0.05, "beat 3 click missing");
        assert!(window_max(&out, 12080, 480) > 0.05, "beat 4 click missing");
        assert!(window_max(&out, 16080, 480) > 0.1, "next downbeat missing");
        // Accent (1800 Hz, amp 0.9) is louder than a normal click (amp 0.55).
        assert!(window_max(&out, 80, 480) > window_max(&out, 4080, 480));
        // Silence between clicks (music buffer is silent here).
        assert!(window_max(&out, 1600, 1600) < 1e-6, "click leaked off-grid");
        assert!(window_max(&out, 5600, 1600) < 1e-6, "click leaked off-grid");
    }

    #[test]
    fn metronome_clicks_follow_tempo_segments() {
        // S06b: 120 BPM until 1.01 s (bar 1), then 60 BPM (1 s beats).
        // sr=8000: seg0 beats at 80, 4080; seg1 downbeat at 8080 (1.01 s),
        // then beats every 8000 frames.
        let sr = 8000;
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(Arc::new(
            PlaybackBuffer::new(vec![0.0f32; 40000], sr, 1),
        ))));
        r.apply_command(RenderCommand::SetGrid(Some(EngineGrid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec: 0.010,
            tempo_segments: vec![
                EngineTempoSegment {
                    start_bar: 0,
                    bpm: 120.0,
                    start_sec: 0.010,
                },
                EngineTempoSegment {
                    start_bar: 1,
                    bpm: 60.0,
                    start_sec: 1.010,
                },
            ],
        })));
        r.apply_command(RenderCommand::SetMetronome(MetronomeSettings {
            enabled: true,
            volume: 1.0,
        }));
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 40000];
        r.render(&mut out);
        assert!(window_max(&out, 80, 480) > 0.1, "seg0 downbeat missing");
        assert!(window_max(&out, 4080, 480) > 0.05, "seg0 beat 2 missing");
        assert!(window_max(&out, 8080, 480) > 0.1, "seg1 downbeat missing");
        assert!(
            window_max(&out, 16080, 480) > 0.05,
            "seg1 beat 2 (1 s later) missing"
        );
        assert!(
            window_max(&out, 24080, 480) > 0.05,
            "seg1 beat 3 (2 s later) missing"
        );
        // No click at the constant-tempo position 12080 (old seg0 beat 4).
        assert!(window_max(&out, 12080, 480) < 1e-6, "click leaked off-grid");
    }

    #[test]
    fn metronome_disabled_and_zero_volume_stay_silent() {
        let sr = 8000;
        let mut r = metronome_renderer(sr, 8000);
        r.apply_command(RenderCommand::SetMetronome(MetronomeSettings {
            enabled: false,
            volume: 1.0,
        }));
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 8000];
        r.render(&mut out);
        assert!(out.iter().all(|v| *v == 0.0));

        let mut r = metronome_renderer(sr, 8000);
        r.apply_command(RenderCommand::SetMetronome(MetronomeSettings {
            enabled: true,
            volume: 0.0,
        }));
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 8000];
        r.render(&mut out);
        assert!(out.iter().all(|v| *v == 0.0));
    }

    #[test]
    fn metronome_seek_reaims_click_cursor() {
        let sr = 8000;
        let mut r = metronome_renderer(sr, 26000);
        r.apply_command(RenderCommand::Play);
        // Seek just before the beat at 1.51 s (frame 12080), then render past it.
        r.apply_command(RenderCommand::SeekSec(1.500));
        let mut out = vec![0.0f32; 1000];
        r.render(&mut out);
        assert!(window_max(&out, 80, 480) > 0.05, "click after seek missing");
        // Seeking back before a click must replay it (cursor re-aimed).
        r.apply_command(RenderCommand::SeekSec(0.0));
        let mut out = vec![0.0f32; 1000];
        r.render(&mut out);
        assert!(window_max(&out, 80, 480) > 0.1, "downbeat replay missing");
    }

    #[test]
    fn metronome_clicks_repeat_across_loop_wrap() {
        let sr = 8000;
        let mut r = metronome_renderer(sr, 26000);
        r.apply_command(RenderCommand::SetLoop(LoopRange {
            start_sec: 0.010,
            end_sec: 0.510,
            enabled: true,
        }));
        r.apply_command(RenderCommand::SeekSec(0.010));
        r.apply_command(RenderCommand::Play);
        // Two loop passes of 4000 frames: click at pass start each time, and
        // the beat at the pass boundary becomes the next pass start click.
        let mut out = vec![0.0f32; 8000];
        r.render(&mut out);
        assert!(
            window_max(&out, 0, 480) > 0.1,
            "first pass downbeat missing"
        );
        assert!(
            window_max(&out, 4000, 480) > 0.05,
            "second pass click missing (cursor not re-aimed at wrap)"
        );
    }

    fn grid_120(first_downbeat_sec: f64) -> EngineGrid {
        EngineGrid {
            bpm: 120.0,
            beats_per_bar: 4,
            beat_unit: 4,
            first_downbeat_sec,
            tempo_segments: vec![],
        }
    }

    #[test]
    fn count_in_length_is_bars_times_bar_length() {
        // 120 BPM 4/4 at 1 kHz: one bar = 2 s = 2000 frames.
        let one = count_in_plan(&grid_120(0.0), 3.0, 1, 1000).unwrap();
        assert_eq!(one.total_frames, 2000);
        assert_eq!(one.beats, 4);
        assert!((one.beat_frames - 500.0).abs() < 1e-9);
        let two = count_in_plan(&grid_120(0.0), 3.0, 2, 1000).unwrap();
        assert_eq!(two.total_frames, 4000);
        assert_eq!(two.beats, 8);
        assert!(count_in_plan(&grid_120(0.0), 3.0, 0, 1000).is_none());
    }

    #[test]
    fn count_in_uses_the_tempo_playing_at_the_target() {
        let grid = EngineGrid {
            bpm: 120.0,
            beats_per_bar: 3,
            beat_unit: 4,
            first_downbeat_sec: 0.0,
            tempo_segments: vec![
                EngineTempoSegment {
                    start_bar: 0,
                    bpm: 120.0,
                    start_sec: 0.0,
                },
                EngineTempoSegment {
                    start_bar: 4,
                    bpm: 60.0,
                    start_sec: 6.0,
                },
            ],
        };
        // Before the change: 3 beats × 0.5 s; after: 3 beats × 1 s.
        assert_eq!(
            count_in_plan(&grid, 2.0, 1, 1000).unwrap().total_frames,
            1500
        );
        assert_eq!(
            count_in_plan(&grid, 7.0, 1, 1000).unwrap().total_frames,
            3000
        );
        // In the pre-roll the first segment's tempo counts.
        let pre = EngineGrid {
            first_downbeat_sec: 1.0,
            ..grid_120(1.0)
        };
        assert_eq!(
            count_in_plan(&pre, 0.2, 1, 1000).unwrap().total_frames,
            2000
        );
    }

    #[test]
    fn count_in_clicks_then_starts_exactly_at_the_target() {
        let sr = 8000; // 5-ms ramp = 40 frames; one beat at 120 BPM = 4000 frames
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(
            sr, 1, 96_000, 0.5,
        ))));
        r.apply_command(RenderCommand::SetMetronome(MetronomeSettings {
            enabled: false,
            volume: 1.0,
        }));
        r.apply_command(RenderCommand::SeekSec(5.0));
        let plan = count_in_plan(&grid_120(0.0), 5.0, 1, sr).unwrap();
        r.apply_command(RenderCommand::PlayCountIn(plan));
        assert_eq!(r.state(), PlaybackState::Playing);
        assert_eq!(r.count_in_remaining_frames(), 16_000);
        assert!((r.status().count_in_sec - 2.0).abs() < 1e-9);

        let mut out = vec![0.0f32; 16_000];
        r.render(&mut out);
        // The playhead waited at the target; the count-in is over.
        assert_eq!(r.frame_pos(), 40_000);
        assert_eq!(r.count_in_remaining_frames(), 0);
        // Clicks (even with the metronome off) on all four beats, the first
        // one accented; no music (DC 0.5) during the count-in.
        for beat in 0..4 {
            assert!(
                window_max(&out, beat * 4000, 480) > 0.05,
                "beat {beat} missing"
            );
        }
        assert!(window_max(&out, 0, 480) > window_max(&out, 4000, 480));
        assert!(window_max(&out, 600, 3000) < 1e-6, "music or click leaked");

        // Music starts on the very next frame with the 5-ms fade-in.
        let mut music = vec![0.0f32; 40];
        r.render(&mut music);
        assert!((music[0] - 0.5 / 40.0).abs() < 1e-5, "got {}", music[0]);
        assert!((music[39] - 0.5).abs() < 1e-5);
        assert_eq!(r.frame_pos(), 40_040);
    }

    #[test]
    fn pause_cancels_a_running_count_in() {
        let sr = 1000;
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(
            sr, 1, 10_000, 0.5,
        ))));
        let plan = count_in_plan(&grid_120(0.0), 0.0, 2, sr).unwrap();
        r.apply_command(RenderCommand::PlayCountIn(plan));
        let mut out = vec![0.0f32; 100];
        r.render(&mut out);
        r.apply_command(RenderCommand::Pause);
        assert_eq!(r.state(), PlaybackState::Paused);
        assert_eq!(r.count_in_remaining_frames(), 0);
        assert_eq!(r.frame_pos(), 0);
        // Count-in while already playing is ignored (no restart, no silence).
        r.apply_command(RenderCommand::Play);
        r.apply_command(RenderCommand::PlayCountIn(plan));
        assert_eq!(r.count_in_remaining_frames(), 0);
    }

    #[test]
    fn takes_mix_at_their_timeline_offset_with_gain() {
        let sr = 1000;
        let mut r = AudioRenderer::new(sr, 1);
        // Silent beat, so every non-zero output frame comes from the take.
        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(sr, 1, 100, 0.0))));
        let take = TakeMixBuffer::new(dc_buffer(sr, 1, 10, 0.8), 0.01, sr, 0.5, true);
        r.apply_command(RenderCommand::SetTakes(vec![take]));
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 30];
        r.render(&mut out);
        // Frames 0..10: before the take start (frame 10) — silence.
        assert!(out[..10].iter().all(|v| *v == 0.0), "take leaked early");
        // Frames 10..20: take 0.8 × gain 0.5 at full ramp.
        assert!((out[15] - 0.4).abs() < 1e-6, "got {}", out[15]);
        // Frames 20..: take ended — silence again.
        assert!(out[25..].iter().all(|v| *v == 0.0), "take overran");
    }

    #[test]
    fn inaudible_takes_stay_silent_and_solo_logic_is_upstream() {
        let sr = 1000;
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(sr, 1, 100, 0.0))));
        let muted = TakeMixBuffer::new(dc_buffer(sr, 1, 50, 1.0), 0.0, sr, 1.0, false);
        r.apply_command(RenderCommand::SetTakes(vec![muted]));
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 20];
        r.render(&mut out);
        assert!(out.iter().all(|v| *v == 0.0));
        // Clearing the take list silences the layer completely.
        r.apply_command(RenderCommand::SetTakes(vec![]));
        r.apply_command(RenderCommand::SeekSec(0.0));
        let mut out2 = vec![0.0f32; 10];
        r.render(&mut out2);
        assert!(out2.iter().all(|v| *v == 0.0));
    }

    #[test]
    fn takes_repeat_with_the_loop() {
        let sr = 1000;
        let mut r = AudioRenderer::new(sr, 1);
        r.apply_command(RenderCommand::LoadBuffer(Some(dc_buffer(sr, 1, 100, 0.0))));
        let take = TakeMixBuffer::new(dc_buffer(sr, 1, 10, 0.8), 0.01, sr, 1.0, true);
        r.apply_command(RenderCommand::SetTakes(vec![take]));
        r.apply_command(RenderCommand::SetLoop(LoopRange {
            start_sec: 0.01,
            end_sec: 0.03,
            enabled: true,
        }));
        r.apply_command(RenderCommand::Play);
        let mut out = vec![0.0f32; 60];
        r.render(&mut out);
        // Loop [10..30) repeats the take start twice: frames 10..20 and 30..40.
        assert!(out[15].abs() > 0.1, "first pass silent: {}", out[15]);
        assert!(out[35].abs() > 0.1, "loop pass silent: {}", out[35]);
    }
}
