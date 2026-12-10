//! Desktop audio playback engine (`cpal`) and pure renderer state machine (plan S03).

pub mod engine;
pub mod recorder;
pub mod render;

pub use engine::{
    AUDIO_DEVICE_CHANGED_EVENT, AudioDeviceInfo, AudioEngine, DeviceChangedPayload, TakeSource,
};
pub use recorder::{
    InputDeviceInfo, RecordedTake, Recorder, RecordingMode, RecordingStartInfo, RecordingState,
    RecordingStatus, list_input_devices,
};
pub use render::{
    EngineGrid, EngineTempoSegment, LoopRange, MetronomeSettings, PlaybackBuffer, PlaybackState,
    PlaybackStatus, TakeMixBuffer,
};
