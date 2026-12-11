import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  capVideoExportResolution,
  exportKaraokeVideo,
  interleaveToPlanar,
  pickAudioConfig,
  pickVideoConfig,
  probeVideoExportSupport,
  videoBitrate,
  VideoExportUnsupportedError,
  VIDEO_DIMENSIONS,
  VIDEO_EXPORT_RESOLUTION_LADDER,
  type AudioEncoderLike,
  type MuxerLike,
  type VideoEncoderLike,
} from './video-export';

class FakeVideoFrame {
  constructor(
    readonly source: unknown,
    readonly init: { timestamp: number; duration?: number },
  ) {}
  close = (): void => undefined;
}

class FakeAudioData {
  constructor(readonly init: Record<string, unknown>) {}
  close = (): void => undefined;
}

let videoSupported = true;
let videoMaxWidth = Number.POSITIVE_INFINITY;
let audioSupported = true;
let audioMaxBitrate = Number.POSITIVE_INFINITY;

function stubWebCodecsGlobals(): void {
  vi.stubGlobal('VideoEncoder', {
    isConfigSupported: (config: VideoEncoderConfig) =>
      Promise.resolve({ supported: videoSupported && config.width <= videoMaxWidth }),
  });
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: (config: AudioEncoderConfig) =>
      Promise.resolve({
        supported: audioSupported && (config.bitrate ?? 0) <= audioMaxBitrate,
      }),
  });
  vi.stubGlobal('VideoFrame', FakeVideoFrame);
  vi.stubGlobal('AudioData', FakeAudioData);
}

beforeEach(() => {
  videoSupported = true;
  videoMaxWidth = Number.POSITIVE_INFINITY;
  audioSupported = true;
  audioMaxBitrate = Number.POSITIVE_INFINITY;
  stubWebCodecsGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('videoBitrate and dimensions', () => {
  it('scales with resolution and frame rate', () => {
    expect(VIDEO_DIMENSIONS.p720).toEqual({ width: 1280, height: 720 });
    expect(VIDEO_DIMENSIONS.p1080.width).toBeGreaterThan(VIDEO_DIMENSIONS.p720.width);
    const base = videoBitrate(1280, 720, 30);
    expect(base).toBeGreaterThan(3_000_000);
    expect(base).toBeLessThan(9_000_000);
    expect(videoBitrate(1280, 720, 60)).toBeGreaterThan(base);
    expect(videoBitrate(1920, 1080, 30)).toBeGreaterThan(base);
    expect(videoBitrate(640, 360, 30)).toBeLessThan(base);
  });

  it('de-interleaves stereo PCM into planar planes', () => {
    const planar = new Float32Array(interleaveToPlanar(new Float32Array([1, 2, 3, 4, 5, 6]), 2));
    expect([...planar]).toEqual([1, 3, 5, 2, 4, 6]);
  });
});

describe('pickVideoConfig', () => {
  it('tries codec strings until one is supported', async () => {
    const tried: string[] = [];
    const config = await pickVideoConfig(1280, 720, 30, 5_000_000, (c) => {
      tried.push(c.codec);
      return Promise.resolve({ supported: tried.length >= 2 });
    });
    expect(config.codec).not.toBe(tried[0]);
    expect(tried).toHaveLength(2);
  });

  it('throws when nothing is supported', async () => {
    await expect(
      pickVideoConfig(1280, 720, 30, 5_000_000, () => Promise.resolve({ supported: false })),
    ).rejects.toBeInstanceOf(VideoExportUnsupportedError);
  });
});

interface FakeRig {
  deps: {
    createVideoEncoder: (
      config: VideoEncoderConfig,
      output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void,
      error: (e: unknown) => void,
    ) => VideoEncoderLike;
    createAudioEncoder: (
      config: AudioEncoderConfig,
      output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void,
      error: (e: unknown) => void,
    ) => AudioEncoderLike;
    createMuxer: () => MuxerLike;
  };
  videoFrames: number[];
  audioStarts: number[];
  muxer: MuxerLike & { finalized: boolean; videoChunks: number; audioChunks: number };
  videoConfig: VideoEncoderConfig | null;
  audioConfig: AudioEncoderConfig | null;
}

function makeRig(): FakeRig {
  const rig: FakeRig = {
    videoFrames: [],
    audioStarts: [],
    videoConfig: null,
    audioConfig: null,
    muxer: {
      finalized: false,
      videoChunks: 0,
      audioChunks: 0,
      target: { buffer: new ArrayBuffer(16) },
      addVideoChunk() {
        this.videoChunks += 1;
      },
      addAudioChunk() {
        this.audioChunks += 1;
      },
      finalize() {
        this.finalized = true;
      },
    },
    deps: {
      createVideoEncoder: (config, output) => {
        rig.videoConfig = config;
        return {
          encodeQueueSize: 0,
          configure: () => undefined,
          encode: (frame) => {
            rig.videoFrames.push((frame as unknown as FakeVideoFrame).init.timestamp);
            output({} as EncodedVideoChunk);
          },
          flush: () => Promise.resolve(),
          close: () => undefined,
        };
      },
      createAudioEncoder: (config, output) => {
        rig.audioConfig = config;
        return {
          encodeQueueSize: 0,
          configure: () => undefined,
          encode: (data) => {
            rig.audioStarts.push((data as unknown as FakeAudioData).init.timestamp as number);
            output({} as EncodedAudioChunk);
          },
          flush: () => Promise.resolve(),
          close: () => undefined,
        };
      },
      createMuxer: () => rig.muxer,
    },
  };
  return rig;
}

describe('pickAudioConfig', () => {
  it('takes the best supported AAC bitrate (Windows caps at 192 kbit/s)', async () => {
    const config = await pickAudioConfig(48_000, 2, (c) =>
      Promise.resolve({ supported: (c.bitrate ?? 0) <= 192_000 }),
    );
    expect(config.bitrate).toBe(192_000);
    expect(config.codec).toBe('mp4a.40.2');
    await expect(
      pickAudioConfig(48_000, 2, () => Promise.resolve({ supported: false })),
    ).rejects.toBeInstanceOf(VideoExportUnsupportedError);
  });
});

describe('probeVideoExportSupport', () => {
  it('reports the largest resolution when every size encodes', async () => {
    expect([...VIDEO_EXPORT_RESOLUTION_LADDER]).toEqual(['p1080', 'p720', 'p480', 'p360']);
    await expect(probeVideoExportSupport()).resolves.toEqual({
      supported: true,
      audioBitrateKbps: 320,
      maxResolution: 'p1080',
    });
  });

  it('falls back to the highest supported size below 720p', async () => {
    videoMaxWidth = 854;
    await expect(probeVideoExportSupport()).resolves.toEqual({
      supported: true,
      audioBitrateKbps: 320,
      maxResolution: 'p480',
    });
  });

  it('reports unsupported with no resolution when nothing encodes', async () => {
    videoSupported = false;
    await expect(probeVideoExportSupport()).resolves.toEqual({
      supported: false,
      audioBitrateKbps: null,
      maxResolution: null,
    });
  });

  it('probes at the requested fps, so a size that only encodes at 30 fps caps at 60 fps', async () => {
    const probed: VideoEncoderConfig[] = [];
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: (config: VideoEncoderConfig) => {
        probed.push({ ...config });
        // 1080p encodes only up to 30 fps; 720p and below encode at any rate.
        return Promise.resolve({
          supported: config.width <= 1280 || (config.framerate ?? 30) <= 30,
        });
      },
    });

    const at60 = await probeVideoExportSupport(60);
    expect(at60).toEqual({ supported: true, audioBitrateKbps: 320, maxResolution: 'p720' });
    expect(probed.length).toBeGreaterThan(0);
    expect(probed.every((config) => config.framerate === 60)).toBe(true);
    expect(
      probed.every((config) => config.bitrate === videoBitrate(config.width, config.height, 60)),
    ).toBe(true);

    probed.length = 0;
    const atDefault = await probeVideoExportSupport();
    expect(atDefault.maxResolution).toBe('p1080');
    expect(probed.every((config) => config.framerate === 30)).toBe(true);
  });

  it('reports unsupported when only the audio encoder is missing', async () => {
    audioSupported = false;
    await expect(probeVideoExportSupport()).resolves.toEqual({
      supported: false,
      audioBitrateKbps: null,
      maxResolution: null,
    });
  });
});

describe('capVideoExportResolution', () => {
  it('caps a selection above the supported maximum and keeps lower ones', () => {
    expect(capVideoExportResolution('p720', 'p480')).toBe('p480');
    expect(capVideoExportResolution('p1080', 'p720')).toBe('p720');
    expect(capVideoExportResolution('p360', 'p480')).toBe('p360');
    expect(capVideoExportResolution('p480', 'p480')).toBe('p480');
    expect(capVideoExportResolution('p720', null)).toBe('p720');
  });
});

describe('exportKaraokeVideo', () => {
  it('renders every frame, streams audio chunks and muxes one MP4', async () => {
    const rig = makeRig();
    const drawFrame = vi.fn();
    const fetches: [number, number][] = [];
    const progress: number[] = [];
    const canvas = document.createElement('canvas');
    const blob = await exportKaraokeVideo({
      canvas,
      drawFrame,
      width: 1280,
      height: 720,
      fps: 10,
      durationSec: 2,
      audio: { sampleRate: 48_000, channels: 2, frames: 96_000 },
      fetchAudioChunk: (start, count) => {
        fetches.push([start, count]);
        return Promise.resolve(new Float32Array(count * 2));
      },
      ...rig.deps,
      onProgress: (fraction) => {
        progress.push(fraction);
      },
      signal: new AbortController().signal,
    });

    expect(blob.type).toBe('video/mp4');
    expect(blob.size).toBe(16);
    expect(drawFrame).toHaveBeenCalledTimes(20);
    expect(drawFrame.mock.calls[0]?.[0]).toBe(0);
    expect(drawFrame.mock.calls.at(-1)?.[0]).toBeCloseTo(1.9);
    expect(rig.videoFrames).toHaveLength(20);
    expect(rig.videoFrames[1]).toBe(100_000);
    expect(fetches).toEqual([
      [0, 48_000],
      [48_000, 48_000],
    ]);
    expect(rig.audioStarts).toEqual([0, 1_000_000]);
    expect(rig.muxer.videoChunks).toBe(20);
    expect(rig.muxer.audioChunks).toBe(2);
    expect(rig.muxer.finalized).toBe(true);
    expect(rig.audioConfig?.bitrate).toBe(320_000);
    expect(rig.audioConfig?.codec).toBe('mp4a.40.2');
    expect(progress.at(-1)).toBe(1);
  });

  it('rejects with AbortError when cancelled mid-render and never finalizes', async () => {
    const rig = makeRig();
    const controller = new AbortController();
    let calls = 0;
    await expect(
      exportKaraokeVideo({
        canvas: document.createElement('canvas'),
        drawFrame: () => {
          calls += 1;
          if (calls === 3) controller.abort();
        },
        width: 640,
        height: 360,
        fps: 10,
        durationSec: 5,
        audio: { sampleRate: 48_000, channels: 2, frames: 48_000 },
        fetchAudioChunk: () => Promise.resolve(new Float32Array(0)),
        ...rig.deps,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(rig.muxer.finalized).toBe(false);
  });

  it('falls back to 192 kbit/s AAC when the platform encoder caps there', async () => {
    audioMaxBitrate = 192_000;
    const rig = makeRig();
    await exportKaraokeVideo({
      canvas: document.createElement('canvas'),
      drawFrame: () => undefined,
      width: 640,
      height: 360,
      fps: 10,
      durationSec: 1,
      audio: { sampleRate: 48_000, channels: 2, frames: 48_000 },
      fetchAudioChunk: (_start, count) => Promise.resolve(new Float32Array(count * 2)),
      ...rig.deps,
      signal: new AbortController().signal,
    });
    expect(rig.audioConfig?.bitrate).toBe(192_000);
  });

  it('encodes below 720p when 720p has no encoder configuration', async () => {
    // 1080p/720p unsupported, 480p fine: the export must not be gated on 720p.
    videoMaxWidth = 854;
    const rig = makeRig();
    const blob = await exportKaraokeVideo({
      canvas: document.createElement('canvas'),
      drawFrame: () => undefined,
      width: 854,
      height: 480,
      fps: 10,
      durationSec: 1,
      audio: { sampleRate: 48_000, channels: 2, frames: 48_000 },
      fetchAudioChunk: (_start, count) => Promise.resolve(new Float32Array(count * 2)),
      ...rig.deps,
      signal: new AbortController().signal,
    });
    expect(blob.size).toBe(16);
    expect(rig.videoConfig?.width).toBe(854);
  });

  it('rejects as unsupported when the platform cannot encode H.264', async () => {
    videoSupported = false;
    const rig = makeRig();
    await expect(
      exportKaraokeVideo({
        canvas: document.createElement('canvas'),
        drawFrame: () => undefined,
        width: 640,
        height: 360,
        fps: 30,
        durationSec: 1,
        audio: { sampleRate: 48_000, channels: 2, frames: 48_000 },
        fetchAudioChunk: () => Promise.resolve(new Float32Array(0)),
        ...rig.deps,
        signal: new AbortController().signal,
      }),
    ).rejects.toBeInstanceOf(VideoExportUnsupportedError);
  });
});
