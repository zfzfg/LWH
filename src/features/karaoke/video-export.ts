import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { VideoExportResolution } from '@/lib/backend';

/**
 * Offline karaoke video encoding with WebCodecs: canvas frames become an
 * H.264 track, the beat (streamed from Rust as 48 kHz stereo PCM) becomes an
 * AAC track at 320 kbit/s, and `mp4-muxer` writes a standard, small MP4.
 * The encoder/muxer objects are injected so tests can drive the exact same
 * orchestration with fakes (no WebCodecs in jsdom/headless Chromium).
 */

/** Frame sizes of the resolution ladder (16:9). */
export const VIDEO_DIMENSIONS: Record<VideoExportResolution, { width: number; height: number }> = {
  p360: { width: 640, height: 360 },
  p480: { width: 854, height: 480 },
  p720: { width: 1280, height: 720 },
  p1080: { width: 1920, height: 1080 },
};

/** The offered resolutions, largest first (the probe/cap order). */
export const VIDEO_EXPORT_RESOLUTION_LADDER: readonly VideoExportResolution[] = (
  Object.keys(VIDEO_DIMENSIONS) as VideoExportResolution[]
).sort((a, b) => VIDEO_DIMENSIONS[b].height - VIDEO_DIMENSIONS[a].height);

/**
 * Caps a requested resolution at the highest supported one: a selection
 * above `maxResolution` exports at `maxResolution`, anything at or below
 * it (and an unknown maximum) keeps the requested resolution.
 */
export function capVideoExportResolution(
  requested: VideoExportResolution,
  maxResolution: VideoExportResolution | null,
): VideoExportResolution {
  if (
    maxResolution === null ||
    VIDEO_EXPORT_RESOLUTION_LADDER.indexOf(requested) >=
      VIDEO_EXPORT_RESOLUTION_LADDER.indexOf(maxResolution)
  ) {
    return requested;
  }
  return maxResolution;
}

/** Best audio bitrate of the export: AAC-LC at up to 320 kbit/s („sehr gut“). */
export const VIDEO_AUDIO_BITRATE = 320_000;
/**
 * AAC bitrates tried in order. The Windows Media Foundation encoder behind
 * WebView2 caps AAC-LC at 192 kbit/s (measured on a real install), while
 * other platforms allow the full 320 kbit/s – so the export takes the best
 * rate the platform encoder actually supports instead of failing outright.
 */
export const VIDEO_AUDIO_BITRATE_OPTIONS = [320_000, 256_000, 192_000, 128_000] as const;
/** PCM frames fetched per audio encode step (1 second at 48 kHz). */
const AUDIO_CHUNK_FRAMES = 48_000;
/** Video encoder queue depth that triggers backpressure waits. */
const MAX_ENCODE_QUEUE = 8;

/** Video bitrate in bit/s for a frame size/rate (small but sharp text). */
export function videoBitrate(width: number, height: number, fps: number): number {
  const megapixels = (width * height) / 1_000_000;
  const perMegapixel = height >= 1080 ? 9_000_000 : height >= 720 ? 5_500_000 : 2_800_000;
  const base = megapixels * perMegapixel * 0.92;
  return Math.round((base * Math.max(0.6, fps / 30)) / 1000) * 1000;
}

/** Raised when this environment has no usable WebCodecs encoder. */
export class VideoExportUnsupportedError extends Error {
  constructor(message = 'WebCodecs video encoder unavailable') {
    super(message);
    this.name = 'VideoExportUnsupportedError';
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('The export was cancelled.', 'AbortError');
  }
}

/** Minimal structural view of `VideoEncoder` (real implementation or fake). */
export interface VideoEncoderLike {
  encodeQueueSize: number;
  configure(config: VideoEncoderConfig): void;
  encode(frame: VideoFrame, options?: VideoEncoderEncodeOptions): void;
  flush(): Promise<void>;
  close(): void;
}

/** Minimal structural view of `AudioEncoder`. */
export interface AudioEncoderLike {
  encodeQueueSize: number;
  configure(config: AudioEncoderConfig): void;
  encode(data: AudioData): void;
  flush(): Promise<void>;
  close(): void;
}

/** Minimal structural view of the mp4-muxer `Muxer`. */
export interface MuxerLike {
  addVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void;
  addAudioChunk(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata): void;
  finalize(): void;
  /** Set by the real muxer when the target is an `ArrayBufferTarget`. */
  target?: { buffer: ArrayBuffer };
}

/** Everything the exporter needs from its environment. */
export interface KaraokeVideoEncodeDeps {
  canvas: HTMLCanvasElement;
  /** Draws the frame at `timeSec` onto `canvas` (see `KaraokeVideoRenderer`). */
  drawFrame: (timeSec: number) => void;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  /** Prepared export audio format from the backend. */
  audio: { sampleRate: number; channels: number; frames: number };
  fetchAudioChunk: (startFrame: number, frameCount: number) => Promise<Float32Array>;
  createVideoEncoder: (
    config: VideoEncoderConfig,
    output: VideoEncoderOutputCallback,
    error: (error: unknown) => void,
  ) => VideoEncoderLike;
  createAudioEncoder: (
    config: AudioEncoderConfig,
    output: AudioEncoderOutputCallback,
    error: (error: unknown) => void,
  ) => AudioEncoderLike;
  createMuxer: (options: {
    width: number;
    height: number;
    fps: number;
    sampleRate: number;
    channels: number;
  }) => MuxerLike;
  onProgress?: (fraction: number) => void;
  signal: AbortSignal;
}

type VideoEncoderOutputCallback = (
  chunk: EncodedVideoChunk,
  metadata?: EncodedVideoChunkMetadata,
) => void;
type AudioEncoderOutputCallback = (
  chunk: EncodedAudioChunk,
  metadata?: EncodedAudioChunkMetadata,
) => void;

/** H.264 codec strings tried in order (High profile, descending level). */
const VIDEO_CODECS = ['avc1.640034', 'avc1.64002a', 'avc1.64001f', 'avc1.42001f'] as const;

/** Picks the first supported H.264 config for the given size/rate/bitrate. */
export async function pickVideoConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  isSupported: (config: VideoEncoderConfig) => Promise<{ supported?: boolean }>,
): Promise<VideoEncoderConfig> {
  for (const codec of VIDEO_CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      hardwareAcceleration: 'prefer-hardware',
      latencyMode: 'quality',
    };
    const support = await isSupported(config).catch(() => ({ supported: false }));
    if (support.supported) return config;
  }
  throw new VideoExportUnsupportedError('no supported H.264 encoder configuration');
}

/** Builds planar `f32` audio planes from interleaved stereo frames. */
export function interleaveToPlanar(interleaved: Float32Array, channels: number): ArrayBuffer {
  const frames = Math.floor(interleaved.length / channels);
  const planar = new Float32Array(frames * channels);
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      planar[channel * frames + frame] = interleaved[frame * channels + channel] ?? 0;
    }
  }
  return planar.buffer;
}

/** Default deps backed by the real WebCodecs/muxer implementations. */
export function defaultVideoEncodeDeps(
  overrides: Partial<KaraokeVideoEncodeDeps> &
    Pick<
      KaraokeVideoEncodeDeps,
      | 'canvas'
      | 'drawFrame'
      | 'width'
      | 'height'
      | 'fps'
      | 'durationSec'
      | 'audio'
      | 'fetchAudioChunk'
      | 'signal'
    >,
): KaraokeVideoEncodeDeps {
  return {
    createVideoEncoder: (_config, output, error) => new VideoEncoder({ output, error }),
    createAudioEncoder: (_config, output, error) => new AudioEncoder({ output, error }),
    createMuxer: (options) =>
      new Muxer({
        target: new ArrayBufferTarget(),
        video: {
          codec: 'avc',
          width: options.width,
          height: options.height,
          frameRate: options.fps,
        },
        audio: { codec: 'aac', sampleRate: options.sampleRate, numberOfChannels: options.channels },
        fastStart: 'in-memory',
        firstTimestampBehavior: 'cross-track-offset',
      }),
    ...overrides,
  };
}

/**
 * Renders and encodes the whole song, resolving with the finished MP4 blob.
 * Frames are drawn offline (faster than realtime); the encoder queue is
 * drained with backpressure so memory stays bounded.
 */
/** Picks the best supported AAC configuration for the given PCM format. */
export async function pickAudioConfig(
  sampleRate: number,
  channels: number,
  isSupported: (config: AudioEncoderConfig) => Promise<{ supported?: boolean }>,
): Promise<AudioEncoderConfig> {
  for (const bitrate of VIDEO_AUDIO_BITRATE_OPTIONS) {
    const config: AudioEncoderConfig = {
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels: channels,
      bitrate,
    };
    const support = await isSupported(config).catch(() => ({ supported: false }));
    if (support.supported === true) return config;
  }
  throw new VideoExportUnsupportedError('no supported AAC encoder configuration');
}

/** What this environment can encode, incl. the best AAC bitrate it offers. */
export interface VideoExportSupport {
  supported: boolean;
  /** Best supported AAC bitrate in kbit/s (`null` when unsupported). */
  audioBitrateKbps: number | null;
  /**
   * Highest offered resolution this environment can encode at the probed
   * frame rate, or `null` when the export is unsupported overall (no video
   * size, or no AAC encoder). The value is fps-specific: an encoder may
   * handle a size at 30 fps but not at 60 fps.
   */
  maxResolution: VideoExportResolution | null;
}

/**
 * Probes WebCodecs video + audio encode support (globals must exist) at
 * the given frame rate (30 fps by default). The offered sizes are tried
 * largest first; the first size with a supported H.264 configuration at
 * `fps` is the export maximum for that frame rate, so an encoder that
 * only handles sub-720p sizes (or a size only up to a lower frame rate)
 * still enables a capped export instead of locking the export out
 * entirely.
 */
export async function probeVideoExportSupport(fps = 30): Promise<VideoExportSupport> {
  const unsupported: VideoExportSupport = {
    supported: false,
    audioBitrateKbps: null,
    maxResolution: null,
  };
  if (
    typeof globalThis.VideoEncoder === 'undefined' ||
    typeof globalThis.AudioEncoder === 'undefined' ||
    typeof globalThis.VideoFrame === 'undefined' ||
    typeof globalThis.AudioData === 'undefined'
  ) {
    return unsupported;
  }
  let maxResolution: VideoExportResolution | null = null;
  for (const candidate of VIDEO_EXPORT_RESOLUTION_LADDER) {
    const { width, height } = VIDEO_DIMENSIONS[candidate];
    try {
      await pickVideoConfig(width, height, fps, videoBitrate(width, height, fps), (config) =>
        VideoEncoder.isConfigSupported(config),
      );
      maxResolution = candidate;
      break;
    } catch {
      // No encoder configuration for this size – try the next smaller one.
    }
  }
  if (maxResolution === null) return unsupported;
  try {
    const audioConfig = await pickAudioConfig(48_000, 2, (config) =>
      AudioEncoder.isConfigSupported(config),
    );
    return {
      supported: true,
      audioBitrateKbps: Math.round((audioConfig.bitrate ?? 0) / 1000),
      maxResolution,
    };
  } catch {
    return unsupported;
  }
}

/** Whether this environment can encode H.264 + AAC via WebCodecs at `fps` (30 by default). */
export async function videoExportSupported(fps = 30): Promise<boolean> {
  return (await probeVideoExportSupport(fps)).supported;
}

export async function exportKaraokeVideo(deps: KaraokeVideoEncodeDeps): Promise<Blob> {
  const { signal } = deps;
  throwIfAborted(signal);
  // No blanket probe at one fixed size here: the requested size (already
  // capped by the caller against the ladder probe) is checked by the
  // pickVideoConfig/pickAudioConfig calls below, so an encoder that only
  // handles sub-720p sizes can still encode a capped export. Only the
  // missing-globals case needs this explicit guard.
  if (
    typeof globalThis.VideoEncoder === 'undefined' ||
    typeof globalThis.AudioEncoder === 'undefined' ||
    typeof globalThis.VideoFrame === 'undefined' ||
    typeof globalThis.AudioData === 'undefined'
  ) {
    throw new VideoExportUnsupportedError();
  }
  const bitrate = videoBitrate(deps.width, deps.height, deps.fps);
  const videoConfig = await pickVideoConfig(deps.width, deps.height, deps.fps, bitrate, (config) =>
    VideoEncoder.isConfigSupported(config),
  );
  const audioConfig = await pickAudioConfig(deps.audio.sampleRate, deps.audio.channels, (config) =>
    AudioEncoder.isConfigSupported(config),
  );

  const muxer = deps.createMuxer({
    width: deps.width,
    height: deps.height,
    fps: deps.fps,
    sampleRate: deps.audio.sampleRate,
    channels: deps.audio.channels,
  });
  let encoderError: Error | null = null;
  const fail = (error: unknown) => {
    encoderError ??= error instanceof Error ? error : new Error(String(error));
  };
  const videoEncoder = deps.createVideoEncoder(
    videoConfig,
    (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    fail,
  );
  const audioEncoder = deps.createAudioEncoder(
    audioConfig,
    (chunk, meta) => {
      muxer.addAudioChunk(chunk, meta);
    },
    fail,
  );
  videoEncoder.configure(videoConfig);
  audioEncoder.configure(audioConfig);

  const totalFrames = Math.max(1, Math.ceil(deps.durationSec * deps.fps));
  const waitForQueue = async () => {
    while (
      videoEncoder.encodeQueueSize > MAX_ENCODE_QUEUE ||
      audioEncoder.encodeQueueSize > MAX_ENCODE_QUEUE
    ) {
      throwIfAborted(signal);
      if (encoderError !== null) throw encoderError;
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
    }
  };

  try {
    for (let frameIndex = 0; frameIndex < totalFrames; frameIndex += 1) {
      throwIfAborted(signal);
      const timeSec = frameIndex / deps.fps;
      deps.drawFrame(timeSec);
      const frame = new VideoFrame(deps.canvas, {
        timestamp: Math.round((frameIndex * 1_000_000) / deps.fps),
        duration: Math.round(1_000_000 / deps.fps),
      });
      videoEncoder.encode(frame, { keyFrame: frameIndex % (deps.fps * 2) === 0 });
      frame.close();
      if (frameIndex % 10 === 0) await waitForQueue();
      deps.onProgress?.((frameIndex + 1) / totalFrames);
    }
    await waitForQueue();

    // Audio in 1-second chunks from the backend's prepared PCM.
    const totalAudioFrames = deps.audio.frames;
    for (let start = 0; start < totalAudioFrames; start += AUDIO_CHUNK_FRAMES) {
      throwIfAborted(signal);
      const count = Math.min(AUDIO_CHUNK_FRAMES, totalAudioFrames - start);
      const interleaved = await deps.fetchAudioChunk(start, count);
      const frames = Math.floor(interleaved.length / deps.audio.channels);
      if (frames === 0) continue;
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: deps.audio.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: deps.audio.channels,
        timestamp: Math.round((start * 1_000_000) / deps.audio.sampleRate),
        data: interleaveToPlanar(interleaved, deps.audio.channels),
      });
      audioEncoder.encode(audioData);
      audioData.close();
      await waitForQueue();
    }

    await videoEncoder.flush();
    await audioEncoder.flush();
    const capturedError = ((): Error | null => encoderError)();
    if (capturedError) throw capturedError;
    throwIfAborted(signal);
  } finally {
    videoEncoder.close();
    audioEncoder.close();
  }

  muxer.finalize();
  const buffer = muxer.target?.buffer;
  if (!buffer) throw new Error('muxer produced no output');
  return new Blob([buffer], { type: 'video/mp4' });
}
