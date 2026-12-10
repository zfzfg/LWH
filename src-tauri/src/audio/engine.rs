//! Dedicated `cpal` audio output thread with lock-free command/retirement
//! queues (`rtrb`), atomic position tracking and device hot-plug recovery.

use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU16, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, DeviceId, ErrorKind as CpalErrorKind, SampleFormat, Stream, StreamConfig};
use lwh_core::audio::{ImportedAudio, prepare_playback_buffer};
use lwh_core::{Error, Result};
use rtrb::{Consumer, Producer, RingBuffer};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Runtime};

use super::render::{
    AudioRenderer, EngineGrid, LoopRange, MetronomeSettings, PlaybackBuffer, PlaybackState,
    PlaybackStatus, RenderCommand, TakeMixBuffer, count_in_plan,
};

/// Tauri event emitted when the active output device changes or fails.
pub const AUDIO_DEVICE_CHANGED_EVENT: &str = "audio://device-changed";

const DEFAULT_SAMPLE_RATE: u32 = 48_000;
const DEFAULT_CHANNELS: u16 = 2;
const CMD_QUEUE_CAPACITY: usize = 64;
const RETIRE_QUEUE_CAPACITY: usize = 32;
const STATUS_INTERVAL: Duration = Duration::from_millis(33);
const PAUSED_POLL_INTERVAL: Duration = Duration::from_millis(500);
const RETRY_DEVICE_INTERVAL: Duration = Duration::from_secs(1);

/// Public description of an audio output device.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceInfo {
    /// Stable device identifier (`cpal::DeviceId` string).
    pub id: String,
    /// Human-readable device name.
    pub name: String,
    /// Whether this device is currently the OS default output device.
    pub is_default: bool,
}

/// Payload emitted with [`AUDIO_DEVICE_CHANGED_EVENT`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeviceChangedPayload {
    /// Active device ID after the change (`None` if no output device is available).
    pub device_id: Option<String>,
    /// Active device name, if available.
    pub device_name: Option<String>,
    /// `"userSelected" | "deviceLost" | "deviceRerouted" | "deviceRestored" | "streamError"`.
    pub reason: String,
    /// Whether playback was paused because of a device loss or error.
    pub paused: bool,
}

#[derive(Debug)]
struct SharedState {
    frame_pos: AtomicU64,
    duration_frames: AtomicU64,
    sample_rate: AtomicU32,
    latency_ns: AtomicU64,
    playing: AtomicBool,
    loaded: AtomicBool,
    loop_enabled: AtomicBool,
    loop_start_bits: AtomicU64,
    loop_end_bits: AtomicU64,
    count_in_frames: AtomicU64,
}

impl SharedState {
    fn new(sample_rate: u32) -> Self {
        Self {
            frame_pos: AtomicU64::new(0),
            duration_frames: AtomicU64::new(0),
            sample_rate: AtomicU32::new(sample_rate),
            latency_ns: AtomicU64::new(0),
            playing: AtomicBool::new(false),
            loaded: AtomicBool::new(false),
            loop_enabled: AtomicBool::new(false),
            loop_start_bits: AtomicU64::new(0.0f64.to_bits()),
            loop_end_bits: AtomicU64::new(0.0f64.to_bits()),
            count_in_frames: AtomicU64::new(0),
        }
    }

    fn set_loop(&self, range: LoopRange) {
        self.loop_start_bits
            .store(range.start_sec.to_bits(), Ordering::Relaxed);
        self.loop_end_bits
            .store(range.end_sec.to_bits(), Ordering::Relaxed);
        self.loop_enabled.store(range.enabled, Ordering::Release);
    }

    fn loop_range(&self) -> LoopRange {
        LoopRange {
            start_sec: f64::from_bits(self.loop_start_bits.load(Ordering::Relaxed)),
            end_sec: f64::from_bits(self.loop_end_bits.load(Ordering::Relaxed)),
            enabled: self.loop_enabled.load(Ordering::Acquire),
        }
    }

    fn snapshot(&self) -> PlaybackStatus {
        let sr = self.sample_rate.load(Ordering::Acquire).max(1);
        let frames = self.frame_pos.load(Ordering::Acquire);
        let duration_frames = self.duration_frames.load(Ordering::Acquire);
        let playing = self.playing.load(Ordering::Acquire);
        let loaded = self.loaded.load(Ordering::Acquire);
        let loop_range = self.loop_range();

        let state = if !loaded {
            PlaybackState::Stopped
        } else if playing {
            PlaybackState::Playing
        } else {
            PlaybackState::Paused
        };

        let raw_sec = frames as f64 / f64::from(sr);
        let count_in_frames = if playing {
            self.count_in_frames.load(Ordering::Acquire)
        } else {
            0
        };
        let latency_sec = if playing {
            (self.latency_ns.load(Ordering::Relaxed) as f64) * 1e-9
        } else {
            0.0
        };
        let latency_sec = if latency_sec > 0.0 && latency_sec < 1.0 {
            latency_sec
        } else {
            0.0
        };
        // Counting in: the playhead waits at the target; the clicks still
        // have the output latency ahead of them.
        let count_in_sec = if count_in_frames > 0 {
            count_in_frames as f64 / f64::from(sr) + latency_sec
        } else {
            0.0
        };
        let position_sec = if playing && count_in_frames == 0 && latency_sec > 0.0 {
            let adjusted = (raw_sec - latency_sec).max(0.0);
            if loop_range.enabled
                && raw_sec >= loop_range.start_sec
                && adjusted < loop_range.start_sec
            {
                raw_sec
            } else {
                adjusted
            }
        } else {
            raw_sec
        };

        PlaybackStatus {
            state,
            position_sec,
            duration_sec: duration_frames as f64 / f64::from(sr),
            r#loop: loop_range,
            count_in_sec,
        }
    }
}

#[derive(Debug)]
struct StreamFormat {
    sample_rate: AtomicU32,
    channels: AtomicU16,
}

impl StreamFormat {
    fn new(sample_rate: u32, channels: u16) -> Self {
        Self {
            sample_rate: AtomicU32::new(sample_rate),
            channels: AtomicU16::new(channels),
        }
    }

    fn get(&self) -> (u32, u16) {
        (
            self.sample_rate.load(Ordering::Acquire).max(1),
            self.channels.load(Ordering::Acquire).max(1),
        )
    }

    fn set(&self, sample_rate: u32, channels: u16) {
        self.sample_rate
            .store(sample_rate.max(1), Ordering::Release);
        self.channels.store(channels.max(1), Ordering::Release);
    }
}

const ERR_NONE: u8 = 0;
const ERR_DEVICE_CHANGED: u8 = 1;
const ERR_DEVICE_LOST: u8 = 2;
const ERR_STREAM_ERROR: u8 = 3;

struct StreamErrorSignal {
    kind: AtomicU8,
}

impl StreamErrorSignal {
    fn new() -> Self {
        Self {
            kind: AtomicU8::new(ERR_NONE),
        }
    }

    fn raise(&self, err_kind: CpalErrorKind) {
        let code = match err_kind {
            CpalErrorKind::Xrun => return,
            CpalErrorKind::DeviceChanged => ERR_DEVICE_CHANGED,
            CpalErrorKind::DeviceNotAvailable | CpalErrorKind::HostUnavailable => ERR_DEVICE_LOST,
            _ => ERR_STREAM_ERROR,
        };
        let _ = self
            .kind
            .try_update(Ordering::AcqRel, Ordering::Acquire, |cur| {
                if code > cur { Some(code) } else { None }
            });
    }

    fn take(&self) -> u8 {
        self.kind.swap(ERR_NONE, Ordering::AcqRel)
    }
}

enum ControlMsg {
    NotifyStatus,
    PrepareForLoad(mpsc::SyncSender<(u32, u16)>),
    ApplyPendingIfNoStream,
    EnsureStreamRunning(mpsc::SyncSender<Result<()>>),
    ListDevices(mpsc::SyncSender<Result<Vec<AudioDeviceInfo>>>),
    SetDevice(Option<String>, mpsc::SyncSender<Result<Option<String>>>),
    Subscribe(
        String,
        Channel<PlaybackStatus>,
        mpsc::SyncSender<PlaybackStatus>,
    ),
    Shutdown,
}

/// Decoded scratch-take audio kept by the engine so device switches can
/// resample the mixer layers for the new output format (plan S13).
#[derive(Debug, Clone)]
pub struct TakeSource {
    /// Interleaved source samples at `sample_rate`/`channels`.
    pub samples: Arc<[f32]>,
    /// Source channel count.
    pub channels: u16,
    /// Source sample rate in Hz.
    pub sample_rate: u32,
    /// Timeline position of the first sample in seconds.
    pub start_sec: f64,
    /// Relative take volume (`0.0..=1.0`).
    pub gain: f32,
    /// Whether the take sounds (mute/solo resolved by the caller).
    pub audible: bool,
}

/// Resamples take sources to the output format as renderer layers.
fn build_take_layers(
    sources: &[TakeSource],
    sample_rate: u32,
    channels: u16,
) -> Result<Vec<TakeMixBuffer>> {
    let mut layers = Vec::with_capacity(sources.len());
    for source in sources {
        let samples = if source.sample_rate == sample_rate && source.channels == channels {
            source.samples.to_vec()
        } else {
            prepare_playback_buffer(
                &source.samples,
                source.channels,
                source.sample_rate,
                channels,
                sample_rate,
            )?
        };
        layers.push(TakeMixBuffer::new(
            Arc::new(PlaybackBuffer::new(samples, sample_rate, channels)),
            source.start_sec,
            sample_rate,
            source.gain,
            source.audible,
        ));
    }
    Ok(layers)
}

/// Manages real-time audio playback on a dedicated OS thread.
pub struct AudioEngine {
    control_tx: mpsc::Sender<ControlMsg>,
    cmd_tx: Mutex<Producer<RenderCommand>>,
    shared: Arc<SharedState>,
    stream_format: Arc<StreamFormat>,
    source_audio: Arc<Mutex<Option<Arc<ImportedAudio>>>>,
    /// Copy of the renderer's grid for control-side planning (count-in).
    grid: Mutex<Option<EngineGrid>>,
    /// Decoded take sources for mixer rebuilds after device switches (S13).
    take_sources: Arc<Mutex<Vec<TakeSource>>>,
    thread: Option<JoinHandle<()>>,
}

impl std::fmt::Debug for AudioEngine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("AudioEngine")
            .field("format", &self.stream_format.get())
            .finish_non_exhaustive()
    }
}

/// State shared between the control side and the engine thread.
#[derive(Debug)]
struct EngineArcs {
    shared: Arc<SharedState>,
    stream_format: Arc<StreamFormat>,
    source_audio: Arc<Mutex<Option<Arc<ImportedAudio>>>>,
    take_sources: Arc<Mutex<Vec<TakeSource>>>,
}

impl EngineArcs {
    fn clone_for_worker(&self) -> Self {
        Self {
            shared: Arc::clone(&self.shared),
            stream_format: Arc::clone(&self.stream_format),
            source_audio: Arc::clone(&self.source_audio),
            take_sources: Arc::clone(&self.take_sources),
        }
    }
}

impl AudioEngine {
    /// Starts the audio engine thread and opens the configured (or default) output device.
    pub fn start<R: Runtime>(app: AppHandle<R>, preferred_device: Option<String>) -> Self {
        let (cmd_tx, cmd_rx) = RingBuffer::<RenderCommand>::new(CMD_QUEUE_CAPACITY);
        let (control_tx, control_rx) = mpsc::channel::<ControlMsg>();
        let arcs = EngineArcs {
            shared: Arc::new(SharedState::new(DEFAULT_SAMPLE_RATE)),
            stream_format: Arc::new(StreamFormat::new(DEFAULT_SAMPLE_RATE, DEFAULT_CHANNELS)),
            source_audio: Arc::new(Mutex::new(None)),
            take_sources: Arc::new(Mutex::new(Vec::new())),
        };
        let worker_arcs = arcs.clone_for_worker();

        let handle = thread::Builder::new()
            .name("lwh-audio-engine".into())
            .spawn(move || {
                run_engine_thread(app, preferred_device, cmd_rx, control_rx, worker_arcs);
            })
            .ok();

        Self {
            control_tx,
            cmd_tx: Mutex::new(cmd_tx),
            shared: arcs.shared,
            stream_format: arcs.stream_format,
            source_audio: arcs.source_audio,
            grid: Mutex::new(None),
            take_sources: arcs.take_sources,
            thread: handle,
        }
    }

    /// Returns the active output stream `(sample_rate, channels)` so imports can
    /// resample directly for playback.
    pub fn output_format(&self) -> (u32, u16) {
        self.stream_format.get()
    }

    /// Stores the latest imported audio and loads its playback buffer into the renderer.
    pub fn load_imported(&self, imported: Arc<ImportedAudio>) -> Result<()> {
        // Ensure any available stream is running so the ring buffer drains cleanly,
        // while still allowing import on systems without an audio output device.
        let (tx, rx) = mpsc::sync_channel(1);
        self.control_tx
            .send(ControlMsg::PrepareForLoad(tx))
            .map_err(|_| Error::AudioDevice("audio engine stopped".into()))?;
        let (sr, ch) = rx
            .recv()
            .map_err(|_| Error::AudioDevice("audio engine did not respond".into()))?;

        let buf = if imported.playback_sample_rate == sr && imported.playback_channels == ch {
            Arc::new(PlaybackBuffer::new(
                imported.playback_samples.clone(),
                sr,
                ch,
            ))
        } else {
            let samples = prepare_playback_buffer(
                &imported.source_samples,
                imported.source_channels,
                imported.source_sample_rate,
                ch,
                sr,
            )?;
            Arc::new(PlaybackBuffer::new(samples, sr, ch))
        };

        let frames = buf.frames as u64;
        {
            let mut guard = self
                .source_audio
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            *guard = Some(imported);
        }

        self.push_render_cmd(RenderCommand::LoadBuffer(Some(buf)))?;
        self.shared.sample_rate.store(sr, Ordering::Release);
        self.shared.duration_frames.store(frames, Ordering::Release);
        self.shared.frame_pos.store(0, Ordering::Release);
        self.shared.playing.store(false, Ordering::Release);
        self.shared.loaded.store(true, Ordering::Release);
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        let _ = self.control_tx.send(ControlMsg::NotifyStatus);
        Ok(())
    }

    /// Starts or resumes playback.
    pub fn play(&self) -> Result<()> {
        if !self.shared.loaded.load(Ordering::Acquire) {
            return Err(Error::InvalidArgument("no audio loaded".into()));
        }
        let (tx, rx) = mpsc::sync_channel(1);
        self.control_tx
            .send(ControlMsg::EnsureStreamRunning(tx))
            .map_err(|_| Error::AudioDevice("audio engine stopped".into()))?;
        rx.recv()
            .map_err(|_| Error::AudioDevice("audio engine did not respond".into()))??;

        self.push_render_cmd(RenderCommand::Play)?;
        let dur = self.shared.duration_frames.load(Ordering::Acquire);
        if self.shared.frame_pos.load(Ordering::Acquire) >= dur {
            self.shared.frame_pos.store(0, Ordering::Release);
        }
        self.shared.playing.store(true, Ordering::Release);
        let _ = self.control_tx.send(ControlMsg::NotifyStatus);
        Ok(())
    }

    /// Counts in `bars` bars (clicks at the tempo playing at the playhead),
    /// then starts playback exactly at the playhead (plan S08). Without a
    /// grid or when already playing this is a plain [`Self::play`].
    pub fn play_count_in(&self, bars: u32) -> Result<()> {
        if !self.shared.loaded.load(Ordering::Acquire) {
            return Err(Error::InvalidArgument("no audio loaded".into()));
        }
        let grid = self
            .grid
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone();
        let sr = self.shared.sample_rate.load(Ordering::Acquire).max(1);
        let dur = self.shared.duration_frames.load(Ordering::Acquire);
        let mut frame = self.shared.frame_pos.load(Ordering::Acquire);
        if frame >= dur {
            frame = 0;
        }
        let plan = grid.and_then(|g| count_in_plan(&g, frame as f64 / f64::from(sr), bars, sr));
        let playing = self.shared.playing.load(Ordering::Acquire);
        let Some(plan) = plan.filter(|p| p.total_frames > 0 && !playing) else {
            return self.play();
        };
        let (tx, rx) = mpsc::sync_channel(1);
        self.control_tx
            .send(ControlMsg::EnsureStreamRunning(tx))
            .map_err(|_| Error::AudioDevice("audio engine stopped".into()))?;
        rx.recv()
            .map_err(|_| Error::AudioDevice("audio engine did not respond".into()))??;

        self.push_render_cmd(RenderCommand::PlayCountIn(plan))?;
        self.shared.frame_pos.store(frame, Ordering::Release);
        self.shared
            .count_in_frames
            .store(plan.total_frames as u64, Ordering::Release);
        self.shared.playing.store(true, Ordering::Release);
        let _ = self.control_tx.send(ControlMsg::NotifyStatus);
        Ok(())
    }

    /// Pauses playback (5-ms fade-out).
    pub fn pause(&self) -> Result<()> {
        self.push_render_cmd(RenderCommand::Pause)?;
        self.shared.playing.store(false, Ordering::Release);
        self.shared.count_in_frames.store(0, Ordering::Release);
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        let _ = self.control_tx.send(ControlMsg::NotifyStatus);
        Ok(())
    }

    /// Seeks to `position_sec`.
    pub fn seek(&self, position_sec: f64) -> Result<()> {
        if !position_sec.is_finite() || position_sec < 0.0 {
            return Err(Error::InvalidArgument("seek position must be >= 0".into()));
        }
        self.push_render_cmd(RenderCommand::SeekSec(position_sec))?;
        let sr = self.shared.sample_rate.load(Ordering::Acquire).max(1);
        let dur = self.shared.duration_frames.load(Ordering::Acquire);
        let target = ((position_sec * f64::from(sr)).round() as u64).min(dur);
        self.shared.frame_pos.store(target, Ordering::Release);
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        let _ = self.control_tx.send(ControlMsg::NotifyStatus);
        Ok(())
    }

    /// Updates loop boundaries and active flag.
    pub fn set_loop(&self, range: LoopRange) -> Result<()> {
        if !range.start_sec.is_finite() || !range.end_sec.is_finite() {
            return Err(Error::InvalidArgument("loop bounds must be finite".into()));
        }
        self.shared.set_loop(range);
        self.push_render_cmd(RenderCommand::SetLoop(range))?;
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        let _ = self.control_tx.send(ControlMsg::NotifyStatus);
        Ok(())
    }

    /// Sets (or clears) the musical grid the metronome clicks follow.
    pub fn set_grid(&self, grid: Option<EngineGrid>) -> Result<()> {
        if let Some(g) = &grid
            && (!g.bpm.is_finite()
                || g.bpm <= 0.0
                || g.beats_per_bar == 0
                || g.beat_unit == 0
                || !g.first_downbeat_sec.is_finite()
                || g.first_downbeat_sec < 0.0)
        {
            return Err(Error::InvalidArgument("invalid grid parameters".into()));
        }
        *self
            .grid
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = grid.clone();
        self.push_render_cmd(RenderCommand::SetGrid(grid))?;
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        Ok(())
    }

    /// Enables/disables the metronome and sets its own volume (`0.0..=1.0`).
    pub fn set_metronome(&self, settings: MetronomeSettings) -> Result<()> {
        if !settings.volume.is_finite() {
            return Err(Error::InvalidArgument(
                "metronome volume must be finite".into(),
            ));
        }
        self.push_render_cmd(RenderCommand::SetMetronome(settings))?;
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        Ok(())
    }

    /// Sets relative playback volume (`0.0..=1.0`).
    pub fn set_volume(&self, volume: f32) -> Result<()> {
        if !volume.is_finite() {
            return Err(Error::InvalidArgument("volume must be finite".into()));
        }
        self.push_render_cmd(RenderCommand::SetVolume(volume.clamp(0.0, 1.0)))?;
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        Ok(())
    }

    /// Replaces the scratch-take mixer layers (plan S13). Sources are kept
    /// so a later device switch can resample them for the new format.
    pub fn set_takes(&self, takes: Vec<TakeSource>) -> Result<()> {
        let (sr, ch) = self.stream_format.get();
        let layers = build_take_layers(&takes, sr, ch)?;
        *self
            .take_sources
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = takes;
        self.push_render_cmd(RenderCommand::SetTakes(layers))?;
        let _ = self.control_tx.send(ControlMsg::ApplyPendingIfNoStream);
        Ok(())
    }

    /// Latest measured output latency in seconds (`0` until the first
    /// callback; used for recording compensation, S13).
    pub fn output_latency_sec(&self) -> f64 {
        let sec = self.shared.latency_ns.load(Ordering::Relaxed) as f64 * 1e-9;
        if sec.is_finite() && sec > 0.0 && sec < 1.0 {
            sec
        } else {
            0.0
        }
    }

    /// Lists available audio output devices.
    pub fn list_devices(&self) -> Result<Vec<AudioDeviceInfo>> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.control_tx
            .send(ControlMsg::ListDevices(tx))
            .map_err(|_| Error::AudioDevice("audio engine stopped".into()))?;
        rx.recv()
            .map_err(|_| Error::AudioDevice("audio engine did not respond".into()))?
    }

    /// Switches to a specific output device ID, or `None` for the system default.
    pub fn set_device(&self, device_id: Option<String>) -> Result<Option<String>> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.control_tx
            .send(ControlMsg::SetDevice(device_id, tx))
            .map_err(|_| Error::AudioDevice("audio engine stopped".into()))?;
        rx.recv()
            .map_err(|_| Error::AudioDevice("audio engine did not respond".into()))?
    }

    /// Subscribes `channel` to receive `PlaybackStatus` updates (~30 Hz while playing)
    /// and returns the immediate current status. One subscription per window
    /// (`subscriber` = window label): a reloaded window replaces its old one,
    /// the main and the stage window both follow the playhead (S08).
    pub fn subscribe(
        &self,
        subscriber: String,
        channel: Channel<PlaybackStatus>,
    ) -> Result<PlaybackStatus> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.control_tx
            .send(ControlMsg::Subscribe(subscriber, channel, tx))
            .map_err(|_| Error::AudioDevice("audio engine stopped".into()))?;
        rx.recv()
            .map_err(|_| Error::AudioDevice("audio engine did not respond".into()))
    }

    /// Raw transport position in seconds (frames rendered so far, without
    /// the output-latency adjustment of [`Self::status`]); the recorder uses
    /// it as the placement anchor of a take (S13b).
    pub fn transport_raw_sec(&self) -> f64 {
        let sr = self.shared.sample_rate.load(Ordering::Acquire).max(1);
        self.shared.frame_pos.load(Ordering::Acquire) as f64 / f64::from(sr)
    }

    /// Current playback status snapshot.
    pub fn status(&self) -> PlaybackStatus {
        self.shared.snapshot()
    }

    fn push_render_cmd(&self, cmd: RenderCommand) -> Result<()> {
        let mut guard = self
            .cmd_tx
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        guard
            .push(cmd)
            .map_err(|_| Error::AudioDevice("audio command queue full".into()))
    }
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        let _ = self.control_tx.send(ControlMsg::Shutdown);
        if let Some(handle) = self.thread.take() {
            let _ = handle.join();
        }
    }
}

struct CallbackState {
    renderer: AudioRenderer,
    cmd_rx: Consumer<RenderCommand>,
    retired_tx: Producer<Arc<PlaybackBuffer>>,
    shared: Arc<SharedState>,
}

impl CallbackState {
    fn drain_commands(&mut self) {
        while let Ok(cmd) = self.cmd_rx.pop() {
            if let Some(old) = self.renderer.apply_command(cmd) {
                let _ = self.retired_tx.push(old);
            }
        }
    }

    fn publish_atomics(&self, info: &cpal::OutputCallbackInfo) {
        self.shared
            .frame_pos
            .store(self.renderer.frame_pos() as u64, Ordering::Release);
        let sr = self.shared.sample_rate.load(Ordering::Relaxed);
        self.shared.duration_frames.store(
            (self.renderer.duration_sec() * f64::from(sr)).round() as u64,
            Ordering::Release,
        );
        self.shared.playing.store(
            self.renderer.state() == PlaybackState::Playing,
            Ordering::Release,
        );
        self.shared.count_in_frames.store(
            self.renderer.count_in_remaining_frames() as u64,
            Ordering::Release,
        );
        self.shared.loaded.store(
            self.renderer.state() != PlaybackState::Stopped,
            Ordering::Release,
        );
        let latency_ns = info
            .timestamp()
            .playback
            .saturating_duration_since(info.timestamp().callback)
            .as_nanos()
            .min(u128::from(u64::MAX)) as u64;
        self.shared.latency_ns.store(latency_ns, Ordering::Relaxed);
    }
}

struct CallbackSlotReturn {
    state: Option<CallbackState>,
    return_to: Arc<Mutex<Option<CallbackState>>>,
}

impl Drop for CallbackSlotReturn {
    fn drop(&mut self) {
        if let Some(state) = self.state.take() {
            *self
                .return_to
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(state);
        }
    }
}

struct EngineContext<R: Runtime> {
    app: AppHandle<R>,
    host: cpal::Host,
    preferred_device: Option<String>,
    active_device_id: Option<String>,
    active_device_name: Option<String>,
    stream: Option<Stream>,
    stream_started: bool,
    shared: Arc<SharedState>,
    stream_format: Arc<StreamFormat>,
    source_audio: Arc<Mutex<Option<Arc<ImportedAudio>>>>,
    take_sources: Arc<Mutex<Vec<TakeSource>>>,
    callback_slot: Arc<Mutex<Option<CallbackState>>>,
    retired_rx: Consumer<Arc<PlaybackBuffer>>,
    error_signal: Arc<StreamErrorSignal>,
    status_channels: Vec<(String, Channel<PlaybackStatus>)>,
    last_sent_status: Option<PlaybackStatus>,
}

impl<R: Runtime> EngineContext<R> {
    fn drain_retired(&mut self) {
        while let Ok(buf) = self.retired_rx.pop() {
            drop(buf);
        }
    }

    fn drain_commands_if_paused(&mut self) {
        let mut guard = self
            .callback_slot
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(cb) = guard.as_mut() {
            cb.drain_commands();
        }
        drop(guard);
        self.drain_retired();
    }

    fn emit_status(&mut self, force: bool) {
        let status = self.shared.snapshot();
        if !force && self.last_sent_status == Some(status) {
            return;
        }
        if self.status_channels.is_empty() {
            return;
        }
        // A closed window's channel fails: forget it.
        self.status_channels
            .retain(|(_, channel)| channel.send(status).is_ok());
        self.last_sent_status = Some(status);
    }

    fn emit_device_changed(&self, reason: &str, paused: bool) {
        let payload = DeviceChangedPayload {
            device_id: self.active_device_id.clone(),
            device_name: self.active_device_name.clone(),
            reason: reason.to_owned(),
            paused,
        };
        if let Err(err) = self.app.emit(AUDIO_DEVICE_CHANGED_EVENT, payload) {
            log::warn!("failed to emit {AUDIO_DEVICE_CHANGED_EVENT}: {err}");
        }
    }

    fn close_stream(&mut self) {
        drop(self.stream.take());
        self.stream_started = false;
        self.drain_retired();
    }

    fn open_stream_on(&mut self, device_id: Option<&str>, start_playing: bool) -> Result<()> {
        let device = resolve_device(&self.host, device_id)?;
        let dev_id_str = device.id().map(|id| id.to_string()).ok();
        let dev_name = device.description().map(|d| d.name().to_owned()).ok();
        let supported = device
            .default_output_config()
            .map_err(|e| Error::AudioDevice(e.to_string()))?;
        let sample_format = supported.sample_format();
        let config: StreamConfig = supported.into();
        let new_sr = config.sample_rate;
        let new_ch = config.channels;

        // Drop old stream first so `CallbackState` returns cleanly to `callback_slot`.
        self.close_stream();

        let prev_pos = self.shared.snapshot().position_sec;
        let prev_loop = self.shared.loop_range();

        let resampled_buf = {
            let source_guard = self
                .source_audio
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if let Some(imported) = source_guard.as_ref() {
                if imported.playback_sample_rate == new_sr && imported.playback_channels == new_ch {
                    Some(Arc::new(PlaybackBuffer::new(
                        imported.playback_samples.clone(),
                        new_sr,
                        new_ch,
                    )))
                } else {
                    let samples = prepare_playback_buffer(
                        &imported.source_samples,
                        imported.source_channels,
                        imported.source_sample_rate,
                        new_ch,
                        new_sr,
                    )?;
                    Some(Arc::new(PlaybackBuffer::new(samples, new_sr, new_ch)))
                }
            } else {
                None
            }
        };

        {
            let mut slot_guard = self
                .callback_slot
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if let Some(cb) = slot_guard.as_mut() {
                cb.drain_commands();
                cb.renderer.reconfigure(new_sr, new_ch);
                if let Some(buf) = resampled_buf {
                    let _ = cb
                        .renderer
                        .apply_command(RenderCommand::LoadBuffer(Some(buf)));
                    let _ = cb.renderer.apply_command(RenderCommand::SeekSec(prev_pos));
                    let _ = cb.renderer.apply_command(RenderCommand::SetLoop(prev_loop));
                }
                // Rebuild take layers for the new format (S13); a failure
                // silences takes instead of breaking the device switch.
                let take_layers = {
                    let guard = self
                        .take_sources
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner);
                    match build_take_layers(&guard, new_sr, new_ch) {
                        Ok(layers) => layers,
                        Err(err) => {
                            log::warn!("could not rebuild take layers: {err}");
                            Vec::new()
                        }
                    }
                };
                let _ = cb
                    .renderer
                    .apply_command(RenderCommand::SetTakes(take_layers));
                if start_playing {
                    let _ = cb.renderer.apply_command(RenderCommand::Play);
                } else {
                    let _ = cb.renderer.apply_command(RenderCommand::Pause);
                }
            }
        }

        let stream = build_typed_stream(
            &device,
            &config,
            sample_format,
            Arc::clone(&self.callback_slot),
            Arc::clone(&self.error_signal),
        )?;

        self.stream_format.set(new_sr, new_ch);
        self.shared.sample_rate.store(new_sr, Ordering::Release);
        self.active_device_id = dev_id_str;
        self.active_device_name = dev_name;

        if self.shared.loaded.load(Ordering::Acquire) || start_playing {
            stream
                .play()
                .map_err(|e| Error::AudioDevice(e.to_string()))?;
            self.stream_started = true;
        }
        self.stream = Some(stream);
        Ok(())
    }

    fn ensure_stream_running(&mut self) -> Result<()> {
        if self.stream.is_none() {
            let pref = self.preferred_device.clone();
            if let Err(err) = self.open_stream_on(pref.as_deref(), false) {
                if pref.is_some() {
                    self.preferred_device = None;
                    self.open_stream_on(None, false)?;
                } else {
                    return Err(err);
                }
            }
        }
        if let Some(stream) = &self.stream
            && !self.stream_started
        {
            stream
                .play()
                .map_err(|e| Error::AudioDevice(e.to_string()))?;
            self.stream_started = true;
        }
        Ok(())
    }

    fn handle_stream_error(&mut self, err_code: u8) {
        if err_code == ERR_NONE {
            return;
        }
        if err_code == ERR_DEVICE_CHANGED {
            self.emit_device_changed("deviceRerouted", false);
            return;
        }

        let was_playing = self.shared.playing.load(Ordering::Acquire);
        self.shared.playing.store(false, Ordering::Release);
        self.close_stream();
        {
            let mut slot_guard = self
                .callback_slot
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            if let Some(cb) = slot_guard.as_mut() {
                cb.drain_commands();
                let _ = cb.renderer.apply_command(RenderCommand::Pause);
            }
        }

        self.preferred_device = None;
        if let Err(err) = self.open_stream_on(None, false) {
            log::warn!("audio device lost and fallback failed: {err}");
            self.active_device_id = None;
            self.active_device_name = None;
        } else {
            log::info!(
                "rebuilt audio stream on default device {:?}",
                self.active_device_name
            );
        }

        let reason = if err_code == ERR_DEVICE_LOST {
            "deviceLost"
        } else {
            "streamError"
        };
        self.emit_device_changed(reason, was_playing);
        self.emit_status(true);
    }
}

fn resolve_device(host: &cpal::Host, preferred_id: Option<&str>) -> Result<Device> {
    if let Some(id_str) = preferred_id {
        let parsed = DeviceId::from_str(id_str)
            .map_err(|e| Error::AudioDevice(format!("invalid device id: {e}")))?;
        return host
            .device_by_id(&parsed)
            .ok_or_else(|| Error::AudioDevice("selected audio device is not available".into()));
    }
    host.default_output_device()
        .ok_or_else(|| Error::AudioDevice("no audio output device available".into()))
}

fn list_host_devices(host: &cpal::Host) -> Result<Vec<AudioDeviceInfo>> {
    let default_id = host
        .default_output_device()
        .and_then(|d| d.id().ok())
        .map(|id| id.to_string());
    let devices = host
        .output_devices()
        .map_err(|e| Error::AudioDevice(e.to_string()))?;

    let mut result = Vec::new();
    for dev in devices {
        let Ok(id) = dev.id() else { continue };
        let id_str = id.to_string();
        let name = dev
            .description()
            .map(|d| d.name().to_owned())
            .unwrap_or_else(|_| id_str.clone());
        let is_default = default_id.as_deref() == Some(id_str.as_str());
        result.push(AudioDeviceInfo {
            id: id_str,
            name,
            is_default,
        });
    }
    Ok(result)
}

fn build_typed_stream(
    device: &Device,
    config: &StreamConfig,
    sample_format: SampleFormat,
    slot: Arc<Mutex<Option<CallbackState>>>,
    error_signal: Arc<StreamErrorSignal>,
) -> Result<Stream> {
    let channels = usize::from(config.channels.max(1));
    let err_cb = move |err: cpal::Error| {
        error_signal.raise(err.kind());
    };

    fn run_typed<T: cpal::SizedSample + cpal::FromSample<f32>>(
        device: &Device,
        config: &StreamConfig,
        channels: usize,
        slot: Arc<Mutex<Option<CallbackState>>>,
        err_cb: impl FnMut(cpal::Error) + Send + 'static,
    ) -> Result<Stream> {
        let mut scratch = [0.0f32; 2048];
        let owned = slot
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take();
        let mut state_guard = CallbackSlotReturn {
            state: owned,
            return_to: slot,
        };

        let chunk_max = (scratch.len() / channels).max(1) * channels;
        device
            .build_output_stream(
                *config,
                move |data: &mut [T], info: &cpal::OutputCallbackInfo| {
                    let Some(state) = state_guard.state.as_mut() else {
                        for sample in data.iter_mut() {
                            *sample = T::EQUILIBRIUM;
                        }
                        return;
                    };
                    state.drain_commands();
                    for chunk in data.chunks_mut(chunk_max) {
                        let f32_slice = &mut scratch[..chunk.len()];
                        state.renderer.render(f32_slice);
                        for (dst, &src) in chunk.iter_mut().zip(f32_slice.iter()) {
                            *dst = T::from_sample(src);
                        }
                    }
                    state.publish_atomics(info);
                },
                err_cb,
                None,
            )
            .map_err(|e| Error::AudioDevice(e.to_string()))
    }

    match sample_format {
        SampleFormat::F32 => run_typed::<f32>(device, config, channels, slot, err_cb),
        SampleFormat::I16 => run_typed::<i16>(device, config, channels, slot, err_cb),
        SampleFormat::U16 => run_typed::<u16>(device, config, channels, slot, err_cb),
        SampleFormat::I32 => run_typed::<i32>(device, config, channels, slot, err_cb),
        SampleFormat::F64 => run_typed::<f64>(device, config, channels, slot, err_cb),
        other => Err(Error::AudioDevice(format!(
            "unsupported device sample format: {other:?}"
        ))),
    }
}

fn run_engine_thread<R: Runtime>(
    app: AppHandle<R>,
    preferred_device: Option<String>,
    cmd_rx: Consumer<RenderCommand>,
    control_rx: mpsc::Receiver<ControlMsg>,
    arcs: EngineArcs,
) {
    let EngineArcs {
        shared,
        stream_format,
        source_audio,
        take_sources,
    } = arcs;
    let host = cpal::default_host();
    let (retired_tx, retired_rx) = RingBuffer::<Arc<PlaybackBuffer>>::new(RETIRE_QUEUE_CAPACITY);
    let callback_slot = Arc::new(Mutex::new(Some(CallbackState {
        renderer: AudioRenderer::new(DEFAULT_SAMPLE_RATE, DEFAULT_CHANNELS),
        cmd_rx,
        retired_tx,
        shared: Arc::clone(&shared),
    })));
    let error_signal = Arc::new(StreamErrorSignal::new());

    let mut ctx = EngineContext {
        app,
        host,
        preferred_device: preferred_device.clone(),
        active_device_id: None,
        active_device_name: None,
        stream: None,
        stream_started: false,
        shared,
        stream_format,
        source_audio,
        take_sources,
        callback_slot,
        retired_rx,
        error_signal,
        status_channels: Vec::new(),
        last_sent_status: None,
    };

    if let Err(err) = ctx.open_stream_on(preferred_device.as_deref(), false) {
        if preferred_device.is_some() {
            log::warn!("saved audio device unavailable ({err}); falling back to system default");
            ctx.preferred_device = None;
            if let Err(def_err) = ctx.open_stream_on(None, false) {
                log::warn!("no audio output device at startup: {def_err}");
            }
        } else {
            log::warn!("no audio output device at startup: {err}");
        }
    }

    loop {
        ctx.drain_retired();

        let err_code = ctx.error_signal.take();
        if err_code != ERR_NONE {
            ctx.handle_stream_error(err_code);
        }

        let is_playing = ctx.shared.playing.load(Ordering::Acquire);
        let is_loaded = ctx.shared.loaded.load(Ordering::Acquire);
        if !is_playing {
            // Catch natural end-of-track transitions immediately without waiting 500 ms.
            ctx.emit_status(false);
        }

        let msg = if is_playing {
            match control_rx.recv_timeout(STATUS_INTERVAL) {
                Ok(m) => Some(m),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    ctx.emit_status(false);
                    None
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        } else if ctx.stream.is_none() && is_loaded {
            match control_rx.recv_timeout(RETRY_DEVICE_INTERVAL) {
                Ok(m) => Some(m),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if ctx.open_stream_on(None, false).is_ok() {
                        ctx.emit_device_changed("deviceRestored", false);
                        ctx.emit_status(true);
                    }
                    None
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        } else if is_loaded {
            match control_rx.recv_timeout(PAUSED_POLL_INTERVAL) {
                Ok(m) => Some(m),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    // Emit end-of-track transition if playback finished between ticks.
                    ctx.emit_status(false);
                    None
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        } else {
            match control_rx.recv() {
                Ok(m) => Some(m),
                Err(_) => break,
            }
        };

        let Some(msg) = msg else { continue };
        match msg {
            ControlMsg::NotifyStatus => {
                ctx.emit_status(true);
            }
            ControlMsg::PrepareForLoad(reply) => {
                let _ = ctx.ensure_stream_running();
                let _ = reply.send(ctx.stream_format.get());
            }
            ControlMsg::ApplyPendingIfNoStream => {
                ctx.drain_commands_if_paused();
            }
            ControlMsg::EnsureStreamRunning(reply) => {
                let _ = reply.send(ctx.ensure_stream_running());
            }
            ControlMsg::ListDevices(reply) => {
                let _ = reply.send(list_host_devices(&ctx.host));
            }
            ControlMsg::SetDevice(device_id, reply) => {
                let res = (|| -> Result<Option<String>> {
                    let was_playing = ctx.shared.playing.load(Ordering::Acquire);
                    let _target = resolve_device(&ctx.host, device_id.as_deref())?;
                    ctx.preferred_device = device_id.clone();
                    ctx.open_stream_on(device_id.as_deref(), was_playing)?;
                    ctx.emit_device_changed("userSelected", false);
                    ctx.emit_status(true);
                    Ok(ctx.active_device_id.clone())
                })();
                let _ = reply.send(res);
            }
            ControlMsg::Subscribe(subscriber, channel, reply) => {
                let status = ctx.shared.snapshot();
                ctx.status_channels
                    .retain(|(label, _)| *label != subscriber);
                ctx.status_channels.push((subscriber, channel));
                ctx.last_sent_status = Some(status);
                let _ = reply.send(status);
            }
            ControlMsg::Shutdown => break,
        }
    }

    ctx.close_stream();
}
