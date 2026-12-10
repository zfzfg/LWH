//! Microphone recorder for scratch takes (plan S13, concept 2.4).
//!
//! A `cpal` input stream downmixes to mono in its callback (no allocation,
//! no locks — only a bounded `rtrb` ring and atomic level meters). A drain
//! thread appends gated samples to memory while a watcher thread opens the
//! capture gate when the music actually starts (after any count-in) and
//! stops the take at the loop wrap (punch) or end of playback. Latency
//! compensation (input buffer estimate + measured output latency + manual
//! offset) is applied to the placement via `lwh_core::audio` pure helpers.

use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{DeviceId, SampleFormat, Stream, StreamConfig};
use lwh_core::audio::compensated_placement;
use lwh_core::{Error, Result};
use rtrb::{Consumer, Producer, RingBuffer};
use serde::{Deserialize, Serialize};
use specta::Type;

use super::engine::AudioEngine;
use super::render::{LoopRange, PlaybackState, PlaybackStatus};

/// Bounded mono ring between the input callback and the drain thread
/// (~5 s at 48 kHz; the drain thread empties it continuously).
const RING_CAPACITY: usize = 1 << 19;
/// Fallback input-latency estimate when the stream reports a default
/// buffer size (512 frames ≈ 10.7 ms at 48 kHz).
const DEFAULT_INPUT_BUFFER_FRAMES: f64 = 512.0;
const WATCH_POLL: Duration = Duration::from_millis(10);
const DRAIN_POLL: Duration = Duration::from_millis(2);

/// Public description of an audio input device.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct InputDeviceInfo {
    /// Stable device identifier (`cpal::DeviceId` string).
    pub id: String,
    /// Human-readable device name.
    pub name: String,
    /// Whether this device is currently the OS default input device.
    pub is_default: bool,
}

/// Recorder lifecycle state (plan S13).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum RecordingState {
    /// No input stream is open.
    Idle,
    /// Input stream open for level metering only.
    Monitoring,
    /// Capturing a take (the gate may still wait for the music, e.g. during
    /// a count-in; `elapsedSec` then stays at 0).
    Recording,
}

/// Snapshot polled by the frontend while monitoring/recording (~10 Hz).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStatus {
    /// Current recorder state.
    pub state: RecordingState,
    /// Smoothed peak level (`0..=1`).
    pub level_peak: f32,
    /// Latest RMS level (`0..=1`).
    pub level_rms: f32,
    /// Seconds since the music (and thus the capture gate) started.
    pub elapsed_sec: f64,
    /// The take ended by itself (loop wrap or end of playback) and waits
    /// for `recording_stop` to collect it.
    pub auto_stopped: bool,
}

/// Where a recording starts (plan S13): at the playhead, or punched into
/// the active loop (single pass, auto-stop at the wrap).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum RecordingMode {
    /// Start at the current playhead; stop manually or at the track end.
    Playhead,
    /// Start at the loop start; stop automatically after one pass.
    Loop,
}

/// Confirmation returned when a recording starts.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RecordingStartInfo {
    /// Intended timeline start in seconds (before compensation).
    pub start_sec: f64,
    /// Input device used for the take.
    pub device_name: String,
}

/// A finished capture, ready to be written as WAV by the command layer.
#[derive(Debug, Clone)]
pub struct RecordedTake {
    /// Mono samples after latency trimming, at `sample_rate`.
    pub samples: Vec<f32>,
    /// Capture sample rate in Hz.
    pub sample_rate: u32,
    /// Compensated timeline position of the first sample in seconds.
    pub start_sec: f64,
    /// Manual offset (settings) that was applied, in milliseconds.
    pub manual_offset_ms: i32,
    /// Total compensation applied (intent − placement) in milliseconds.
    pub compensation_ms: i32,
    /// Input device the take was captured on.
    pub device_name: String,
}

/// Atomic meters updated by the input callback (floats as bits; peaks are
/// non-negative so `fetch_max` on the bits orders correctly).
#[derive(Debug, Default)]
struct Levels {
    peak_bits: AtomicU32,
    rms_bits: AtomicU32,
    failed: AtomicBool,
    overflow: AtomicBool,
}

impl Levels {
    fn publish(&self, peak: f32, rms: f32) {
        let _ = self.peak_bits.fetch_max(peak.to_bits(), Ordering::Relaxed);
        self.rms_bits.store(rms.to_bits(), Ordering::Relaxed);
    }

    /// Peak with gentle decay between polls (called ~10×/s by the UI).
    fn decayed_peak(&self) -> f32 {
        let current = f32::from_bits(self.peak_bits.load(Ordering::Relaxed));
        let decayed = current * 0.82;
        self.peak_bits.store(decayed.to_bits(), Ordering::Relaxed);
        decayed
    }

    fn reset(&self) {
        self.peak_bits.store(0, Ordering::Relaxed);
        self.rms_bits.store(0, Ordering::Relaxed);
        self.overflow.store(false, Ordering::Relaxed);
    }
}

/// What the watcher thread learned from one engine snapshot.
#[derive(Debug, Clone, Copy, PartialEq)]
enum WatchAction {
    /// Nothing to do yet (not armed, counting in, or capturing normally).
    Continue,
    /// Music started: open the capture gate. `anchor_sec` is the raw
    /// transport position at that moment (before output-latency
    /// adjustment), the timeline position of the first captured sample.
    OpenGate { anchor_sec: f64 },
    /// The take ended by itself (loop wrap or playback stopped).
    AutoStop { pause: bool },
}

/// Pure watcher state machine (plan S13, fixed in S13b): the gate only
/// opens once the session is *armed* — after the recorder issued its own
/// seek + play — so a transport that was already playing (or a status
/// read before the seek landed) can never open the gate early, and the
/// placement anchor is the transport position actually reached when the
/// gate opened instead of the intended start (a 10-ms poll, or ~16 ms on
/// Windows' default timer, used to shift every take early by that lag).
#[derive(Debug, Clone, Copy)]
struct WatchState {
    gate_on: bool,
    prev_pos: f64,
}

impl WatchState {
    const fn new() -> Self {
        Self {
            gate_on: false,
            prev_pos: 0.0,
        }
    }

    fn step(
        &mut self,
        armed: bool,
        snapshot: &PlaybackStatus,
        raw_sec: f64,
        mode: RecordingMode,
        loop_range: LoopRange,
    ) -> WatchAction {
        if !armed {
            return WatchAction::Continue;
        }
        if !self.gate_on {
            if snapshot.state == PlaybackState::Playing && snapshot.count_in_sec <= 0.0 {
                self.gate_on = true;
                self.prev_pos = raw_sec;
                return WatchAction::OpenGate {
                    anchor_sec: raw_sec,
                };
            }
            return WatchAction::Continue;
        }
        if snapshot.state != PlaybackState::Playing {
            return WatchAction::AutoStop { pause: false };
        }
        if mode == RecordingMode::Loop {
            let loop_len = loop_range.end_sec - loop_range.start_sec;
            let wrapped =
                raw_sec + loop_len * 0.5 < self.prev_pos && self.prev_pos >= loop_range.start_sec;
            if wrapped {
                return WatchAction::AutoStop { pause: true };
            }
        }
        self.prev_pos = raw_sec;
        WatchAction::Continue
    }
}

struct Session {
    done: Arc<AtomicBool>,
    auto_stopped: Arc<AtomicBool>,
    gate_open_at: Arc<Mutex<Option<Instant>>>,
    gate_anchor_sec: Arc<Mutex<Option<f64>>>,
    drain_handle: Option<JoinHandle<Option<Consumer<f32>>>>,
    watcher_handle: Option<JoinHandle<()>>,
    intent_sec: f64,
    manual_offset_ms: i32,
}

struct RecorderInner {
    stream: Option<Stream>,
    consumer: Option<Consumer<f32>>,
    gate: Arc<AtomicBool>,
    levels: Arc<Levels>,
    samples: Arc<Mutex<Vec<f32>>>,
    device_id: Option<String>,
    device_name: String,
    sample_rate: u32,
    input_latency_sec: f64,
    session: Option<Session>,
}

impl std::fmt::Debug for RecorderInner {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RecorderInner")
            .field("recording", &self.session.is_some())
            .field("stream_open", &self.stream.is_some())
            .field("device", &self.device_name)
            .finish_non_exhaustive()
    }
}

impl Default for RecorderInner {
    fn default() -> Self {
        Self {
            stream: None,
            consumer: None,
            gate: Arc::new(AtomicBool::new(false)),
            levels: Arc::new(Levels::default()),
            samples: Arc::new(Mutex::new(Vec::new())),
            device_id: None,
            device_name: String::new(),
            sample_rate: 48_000,
            input_latency_sec: 0.0,
            session: None,
        }
    }
}

/// Microphone recorder shared via Tauri state. Opening the input stream is
/// lazy (monitor or record), so headless machines without a microphone
/// still start the app normally; failures surface as typed errors.
#[derive(Debug, Default)]
pub struct Recorder {
    inner: Mutex<RecorderInner>,
}

fn denied(message: impl Into<String>) -> Error {
    Error::MicrophoneDenied(message.into())
}

fn resolve_input_device(
    host: &cpal::Host,
    preferred_id: Option<&str>,
) -> Result<(cpal::Device, Option<String>)> {
    if let Some(id_str) = preferred_id {
        let parsed = DeviceId::from_str(id_str)
            .map_err(|e| denied(format!("invalid input device id: {e}")))?;
        let device = host
            .device_by_id(&parsed)
            .ok_or_else(|| Error::NoInputDevice("selected input device is not available".into()))?;
        let id = device.id().map(|id| id.to_string()).ok();
        return Ok((device, id));
    }
    let device = host
        .default_input_device()
        .ok_or_else(|| Error::NoInputDevice("no audio input device available".into()))?;
    let id = device.id().map(|id| id.to_string()).ok();
    Ok((device, id))
}

/// Lists available audio input devices.
pub fn list_input_devices() -> Result<Vec<InputDeviceInfo>> {
    let host = cpal::default_host();
    let default_id = host
        .default_input_device()
        .and_then(|d| d.id().ok())
        .map(|id| id.to_string());
    let devices = host
        .input_devices()
        .map_err(|e| Error::NoInputDevice(e.to_string()))?;
    let mut result = Vec::new();
    for dev in devices {
        let Ok(id) = dev.id() else { continue };
        let id_str = id.to_string();
        let name = dev
            .description()
            .map(|d| d.name().to_owned())
            .unwrap_or_else(|_| id_str.clone());
        result.push(InputDeviceInfo {
            is_default: default_id.as_deref() == Some(id_str.as_str()),
            id: id_str,
            name,
        });
    }
    Ok(result)
}

fn build_typed_input_stream<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    sample_format: SampleFormat,
    mut producer: Producer<f32>,
    gate: Arc<AtomicBool>,
    levels: Arc<Levels>,
) -> Result<Stream>
where
    T: cpal::SizedSample + cpal::FromSample<f32>,
    f32: cpal::FromSample<T>,
{
    let channels = usize::from(config.channels.max(1));
    let err_levels = Arc::clone(&levels);
    device
        .build_input_stream(
            *config,
            move |data: &[T], _: &cpal::InputCallbackInfo| {
                let mut peak = 0.0f32;
                let mut sum_sq = 0.0f32;
                let mut count = 0usize;
                let capturing = gate.load(Ordering::Relaxed);
                for frame in data.chunks_exact(channels) {
                    let mut mono = 0.0f32;
                    for sample in frame {
                        mono += <f32 as cpal::FromSample<T>>::from_sample_(*sample);
                    }
                    mono /= channels as f32;
                    if mono.is_finite() {
                        peak = peak.max(mono.abs());
                        sum_sq += mono * mono;
                        count += 1;
                        if capturing && producer.push(mono).is_err() {
                            levels.overflow.store(true, Ordering::Relaxed);
                        }
                    }
                }
                if count > 0 {
                    levels.publish(peak, (sum_sq / count as f32).sqrt());
                }
            },
            move |_err| {
                err_levels.failed.store(true, Ordering::Relaxed);
            },
            None,
        )
        .map_err(|e| {
            let _ = sample_format;
            denied(e.to_string())
        })
}

impl Recorder {
    fn lock(&self) -> std::sync::MutexGuard<'_, RecorderInner> {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Opens (or keeps) the input stream for `device_id` (`None` = default).
    fn ensure_stream(&self, device_id: Option<&str>) -> Result<()> {
        let mut inner = self.lock();
        if inner.stream.is_some() {
            let same = match (device_id, &inner.device_id) {
                (None, _) => true,
                (Some(want), Some(have)) => want == have,
                (Some(_), None) => false,
            };
            // A missing consumer outside a session means the stream is in a
            // broken state (e.g. drain thread could not start): reopen it.
            let consumer_ok = inner.consumer.is_some() || inner.session.is_some();
            if same && consumer_ok {
                return Ok(());
            }
        }
        // Close any previous stream before opening the next device.
        drop(inner.stream.take());
        inner.consumer = None;
        inner.gate.store(false, Ordering::Relaxed);
        inner.levels.failed.store(false, Ordering::Relaxed);

        let host = cpal::default_host();
        let (device, resolved_id) = resolve_input_device(&host, device_id)?;
        let device_name = device
            .description()
            .map(|d| d.name().to_owned())
            .unwrap_or_else(|_| resolved_id.clone().unwrap_or_default());
        let supported = device
            .default_input_config()
            .map_err(|e| denied(e.to_string()))?;
        let sample_format = supported.sample_format();
        let config: StreamConfig = supported.into();
        let sample_rate = config.sample_rate.max(1);
        let input_latency_sec = match config.buffer_size {
            cpal::BufferSize::Fixed(frames) if frames > 0 => {
                f64::from(frames) / f64::from(sample_rate)
            }
            _ => DEFAULT_INPUT_BUFFER_FRAMES / f64::from(sample_rate),
        };

        let (producer, consumer) = RingBuffer::<f32>::new(RING_CAPACITY);
        let stream = match sample_format {
            SampleFormat::F32 => build_typed_input_stream::<f32>(
                &device,
                &config,
                sample_format,
                producer,
                Arc::clone(&inner.gate),
                Arc::clone(&inner.levels),
            ),
            SampleFormat::I16 => build_typed_input_stream::<i16>(
                &device,
                &config,
                sample_format,
                producer,
                Arc::clone(&inner.gate),
                Arc::clone(&inner.levels),
            ),
            SampleFormat::U16 => build_typed_input_stream::<u16>(
                &device,
                &config,
                sample_format,
                producer,
                Arc::clone(&inner.gate),
                Arc::clone(&inner.levels),
            ),
            SampleFormat::I32 => build_typed_input_stream::<i32>(
                &device,
                &config,
                sample_format,
                producer,
                Arc::clone(&inner.gate),
                Arc::clone(&inner.levels),
            ),
            SampleFormat::F64 => build_typed_input_stream::<f64>(
                &device,
                &config,
                sample_format,
                producer,
                Arc::clone(&inner.gate),
                Arc::clone(&inner.levels),
            ),
            other => {
                return Err(denied(format!(
                    "unsupported input sample format: {other:?}"
                )));
            }
        }?;
        stream.play().map_err(|e| denied(e.to_string()))?;
        if inner.levels.failed.load(Ordering::Relaxed) {
            return Err(denied("input stream failed to start"));
        }
        inner.stream = Some(stream);
        inner.consumer = Some(consumer);
        inner.device_id = resolved_id;
        inner.device_name = device_name;
        inner.sample_rate = sample_rate;
        inner.input_latency_sec = input_latency_sec;
        Ok(())
    }

    /// Starts level metering without capturing (idempotent).
    pub fn start_monitoring(&self, device_id: Option<&str>) -> Result<()> {
        {
            let inner = self.lock();
            if inner.session.is_some() {
                return Err(Error::InvalidArgument("recording in progress".into()));
            }
        }
        self.ensure_stream(device_id)
    }

    /// Stops metering by closing the input stream (idempotent).
    pub fn stop_monitoring(&self) -> Result<()> {
        let mut inner = self.lock();
        if inner.session.is_some() {
            return Err(Error::InvalidArgument("recording in progress".into()));
        }
        drop(inner.stream.take());
        inner.consumer = None;
        inner.device_id = None;
        inner.gate.store(false, Ordering::Relaxed);
        Ok(())
    }

    /// Reopens the input stream on another device (never while recording).
    pub fn restart_stream(&self, device_id: Option<&str>) -> Result<()> {
        self.stop_monitoring()?;
        self.ensure_stream(device_id)
    }

    /// Current snapshot for the level meter and recording state.
    pub fn status(&self) -> RecordingStatus {
        let inner = self.lock();
        let (state, elapsed_sec, auto_stopped) = match &inner.session {
            Some(session) => {
                let elapsed = session
                    .gate_open_at
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .map_or(0.0, |start| start.elapsed().as_secs_f64());
                (
                    RecordingState::Recording,
                    elapsed,
                    session.auto_stopped.load(Ordering::Relaxed),
                )
            }
            None if inner.stream.is_some() => (RecordingState::Monitoring, 0.0, false),
            None => (RecordingState::Idle, 0.0, false),
        };
        RecordingStatus {
            state,
            level_peak: inner.levels.decayed_peak(),
            level_rms: f32::from_bits(inner.levels.rms_bits.load(Ordering::Relaxed)),
            elapsed_sec,
            auto_stopped,
        }
    }

    /// Starts a take: seeks to the intent position, starts playback (with
    /// count-in when requested) and captures from the music start on.
    pub fn start_recording(
        &self,
        engine: &Arc<AudioEngine>,
        mode: RecordingMode,
        count_in_bars: u32,
        manual_offset_ms: i32,
        device_id: Option<&str>,
    ) -> Result<RecordingStartInfo> {
        let mut status = engine.status();
        if status.state == PlaybackState::Stopped {
            return Err(Error::InvalidArgument("no audio loaded".into()));
        }
        // Recording from a running transport: stop it first, so the count-in
        // is honored (`play_count_in` is a plain play while playing) and the
        // watcher never sees the old pass as "music started" (S13b).
        if status.state == PlaybackState::Playing {
            engine.pause()?;
            status = engine.status();
        }
        let loop_range = status.r#loop;
        let intent_sec = match mode {
            RecordingMode::Playhead => status.position_sec.max(0.0),
            RecordingMode::Loop => {
                if loop_range.enabled && loop_range.end_sec > loop_range.start_sec {
                    loop_range.start_sec
                } else {
                    return Err(Error::InvalidArgument(
                        "loop punch needs an active loop".into(),
                    ));
                }
            }
        };

        self.ensure_stream(device_id)?;

        let mut inner = self.lock();
        if inner.session.is_some() {
            return Err(Error::InvalidArgument("already recording".into()));
        }
        if inner.stream.is_none() || inner.consumer.is_none() {
            return Err(denied("input stream is not open"));
        }
        // Discard anything buffered while monitoring; start capture empty.
        match inner.consumer.as_mut() {
            Some(consumer) => while consumer.pop().is_ok() {},
            None => return Err(denied("input stream is not open")),
        }
        inner
            .samples
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clear();
        inner.levels.reset();
        inner.gate.store(false, Ordering::Relaxed);

        let done = Arc::new(AtomicBool::new(false));
        let auto_stopped = Arc::new(AtomicBool::new(false));
        let armed = Arc::new(AtomicBool::new(false));
        let gate_open_at: Arc<Mutex<Option<Instant>>> = Arc::new(Mutex::new(None));
        let gate_anchor_sec: Arc<Mutex<Option<f64>>> = Arc::new(Mutex::new(None));

        // Drain thread: ring -> sample buffer, returns the consumer.
        let Some(mut consumer) = inner.consumer.take() else {
            return Err(denied("input stream is not open"));
        };
        let drain_samples = Arc::clone(&inner.samples);
        let drain_done = Arc::clone(&done);
        let drain_handle = thread::Builder::new()
            .name("lwh-recorder-drain".into())
            .spawn(move || {
                loop {
                    let mut moved = false;
                    while let Ok(value) = consumer.pop() {
                        drain_samples
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner)
                            .push(value);
                        moved = true;
                    }
                    if drain_done.load(Ordering::Relaxed) {
                        // Final pass above already emptied the ring.
                        if !moved {
                            break;
                        }
                    } else if !moved {
                        thread::sleep(DRAIN_POLL);
                    }
                }
                Some(consumer)
            })
            .ok();

        // Watcher thread: open the gate at the music start, auto-stop at
        // the loop wrap (punch) or when playback ends.
        let watcher_engine = Arc::clone(engine);
        let watcher_done = Arc::clone(&done);
        let watcher_auto = Arc::clone(&auto_stopped);
        let watcher_armed = Arc::clone(&armed);
        let watcher_gate = Arc::clone(&inner.gate);
        let watcher_opened = Arc::clone(&gate_open_at);
        let watcher_anchor = Arc::clone(&gate_anchor_sec);
        let watcher_handle = thread::Builder::new()
            .name("lwh-recorder-watch".into())
            .spawn(move || {
                let mut watch = WatchState::new();
                loop {
                    if watcher_done.load(Ordering::Relaxed) {
                        break;
                    }
                    let armed = watcher_armed.load(Ordering::Acquire);
                    let snapshot = watcher_engine.status();
                    let raw_sec = watcher_engine.transport_raw_sec();
                    match watch.step(armed, &snapshot, raw_sec, mode, loop_range) {
                        WatchAction::Continue => {}
                        WatchAction::OpenGate { anchor_sec } => {
                            watcher_gate.store(true, Ordering::Relaxed);
                            *watcher_anchor
                                .lock()
                                .unwrap_or_else(std::sync::PoisonError::into_inner) =
                                Some(anchor_sec);
                            *watcher_opened
                                .lock()
                                .unwrap_or_else(std::sync::PoisonError::into_inner) =
                                Some(Instant::now());
                        }
                        WatchAction::AutoStop { pause } => {
                            watcher_gate.store(false, Ordering::Relaxed);
                            watcher_auto.store(true, Ordering::Relaxed);
                            if pause {
                                let _ = watcher_engine.pause();
                            }
                            break;
                        }
                    }
                    thread::sleep(WATCH_POLL);
                }
            })
            .ok();

        let device_name = inner.device_name.clone();
        inner.session = Some(Session {
            done: Arc::clone(&done),
            auto_stopped,
            gate_open_at,
            gate_anchor_sec,
            drain_handle,
            watcher_handle,
            intent_sec,
            manual_offset_ms,
        });
        drop(inner);

        // Seek + start playback; on failure, roll the session back.
        let start_result = (|| -> Result<()> {
            engine.seek(intent_sec)?;
            if count_in_bars > 0 {
                engine.play_count_in(count_in_bars.min(4))
            } else {
                engine.play()
            }
        })();
        if let Err(err) = start_result {
            let _ = self.cancel_recording(engine);
            return Err(err);
        }
        armed.store(true, Ordering::Release);
        Ok(RecordingStartInfo {
            start_sec: intent_sec,
            device_name,
        })
    }

    /// Ends the session threads and returns the consumer to the stream.
    fn finish_session(&self, engine: &Arc<AudioEngine>, mut session: Session) -> RecordedTake {
        session.done.store(true, Ordering::Relaxed);
        {
            let inner = self.lock();
            inner.gate.store(false, Ordering::Relaxed);
        }
        if let Some(watcher) = session.watcher_handle.take() {
            let _ = watcher.join();
        }
        let consumer = match session.drain_handle.take() {
            Some(handle) => handle.join().ok().flatten(),
            None => None,
        };
        let _ = engine.pause();
        let mut inner = self.lock();
        if consumer.is_some() {
            inner.consumer = consumer;
        }
        let captured = std::mem::take(
            &mut *inner
                .samples
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner),
        );
        let sample_rate = inner.sample_rate;
        let input_latency_sec = inner.input_latency_sec;
        let device_name = inner.device_name.clone();
        drop(inner);

        // The first captured sample belongs to the transport position reached
        // when the gate opened (falls back to the intent if it never did).
        let anchor_sec = session
            .gate_anchor_sec
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .unwrap_or(session.intent_sec);
        let placement = compensated_placement(
            anchor_sec,
            input_latency_sec,
            engine.output_latency_sec(),
            session.manual_offset_ms,
            sample_rate,
        );
        let trim = placement.trim_frames.min(captured.len());
        let samples = captured[trim..].to_vec();
        RecordedTake {
            compensation_ms: ((anchor_sec - placement.start_sec) * 1000.0).round() as i32,
            samples,
            sample_rate,
            start_sec: placement.start_sec,
            manual_offset_ms: session.manual_offset_ms,
            device_name,
        }
    }

    fn take_session(&self) -> Result<Session> {
        let mut inner = self.lock();
        inner
            .session
            .take()
            .ok_or_else(|| Error::InvalidArgument("not recording".into()))
    }

    /// Stops capturing and returns the compensated mono take.
    pub fn stop_recording(&self, engine: &Arc<AudioEngine>) -> Result<RecordedTake> {
        let session = self.take_session()?;
        let take = self.finish_session(engine, session);
        if take.samples.is_empty() {
            return Err(Error::InvalidArgument(
                "no audio was captured — check the microphone input".into(),
            ));
        }
        Ok(take)
    }

    /// Discards the running take and pauses playback (idempotent).
    pub fn cancel_recording(&self, engine: &Arc<AudioEngine>) -> Result<()> {
        let session = match self.take_session() {
            Ok(session) => session,
            Err(_) => return Ok(()),
        };
        let _ = self.finish_session(engine, session);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn status(state: PlaybackState, position_sec: f64, count_in_sec: f64) -> PlaybackStatus {
        PlaybackStatus {
            state,
            position_sec,
            duration_sec: 120.0,
            r#loop: LoopRange {
                start_sec: 8.0,
                end_sec: 16.0,
                enabled: true,
            },
            count_in_sec,
        }
    }

    fn loop_range() -> LoopRange {
        LoopRange {
            start_sec: 8.0,
            end_sec: 16.0,
            enabled: true,
        }
    }

    #[test]
    fn gate_waits_until_the_session_is_armed() {
        // Regression (S13b): recording while the transport was already
        // playing opened the gate on the very first poll — before the
        // recorder's own seek — so pre-seek audio landed in the take.
        let mut watch = WatchState::new();
        let playing = status(PlaybackState::Playing, 13.0, 0.0);
        assert_eq!(
            watch.step(false, &playing, 13.0, RecordingMode::Playhead, loop_range()),
            WatchAction::Continue
        );
        assert!(!watch.gate_on);
    }

    #[test]
    fn gate_anchor_is_the_reached_transport_position() {
        // Regression (S13b): the gate opened one poll (10–16 ms) after the
        // music started, but the take was placed at the intent — every take
        // played early by that lag. The anchor is the raw position reached.
        let mut watch = WatchState::new();
        let counting = status(PlaybackState::Playing, 4.0, 0.8);
        assert_eq!(
            watch.step(true, &counting, 4.0, RecordingMode::Playhead, loop_range()),
            WatchAction::Continue
        );
        let started = status(PlaybackState::Playing, 4.0, 0.0);
        assert_eq!(
            watch.step(true, &started, 4.014, RecordingMode::Playhead, loop_range()),
            WatchAction::OpenGate { anchor_sec: 4.014 }
        );
        let placement = compensated_placement(4.014, 0.010, 0.015, 0, 48_000);
        assert!((placement.start_sec - 3.989).abs() < 1e-9);
    }

    #[test]
    fn loop_punch_stops_at_the_wrap_and_playhead_at_the_end() {
        let mut watch = WatchState::new();
        let play = |pos| status(PlaybackState::Playing, pos, 0.0);
        assert!(matches!(
            watch.step(true, &play(8.0), 8.0, RecordingMode::Loop, loop_range()),
            WatchAction::OpenGate { .. }
        ));
        assert_eq!(
            watch.step(true, &play(15.9), 15.9, RecordingMode::Loop, loop_range()),
            WatchAction::Continue
        );
        assert_eq!(
            watch.step(true, &play(8.05), 8.05, RecordingMode::Loop, loop_range()),
            WatchAction::AutoStop { pause: true }
        );

        let mut head = WatchState::new();
        let _ = head.step(true, &play(1.0), 1.0, RecordingMode::Playhead, loop_range());
        let paused = status(PlaybackState::Paused, 120.0, 0.0);
        assert_eq!(
            head.step(true, &paused, 120.0, RecordingMode::Playhead, loop_range()),
            WatchAction::AutoStop { pause: false }
        );
    }
}
