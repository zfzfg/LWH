import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, DEFAULT_SETTINGS } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import type { Project } from '@/lib/project/types';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings, useSettingsStore } from '@/store/settingsStore';
import { VideoExportDialog, videoExportFileName, joinExportPath } from './VideoExportDialog';
import type { AudioEncoderLike, MuxerLike, VideoEncoderLike } from './video-export';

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

const noop = (): void => undefined;

function stubCanvasContext(): void {
  const ctx = {
    canvas: { width: 640, height: 360 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    textAlign: 'left',
    measureText: (text: string) => ({ width: text.length * 8 }),
    fillText: noop,
    fillRect: noop,
    beginPath: noop,
    arc: noop,
    stroke: noop,
    fill: noop,
    save: noop,
    restore: noop,
    clip: noop,
    rect: noop,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { load: () => Promise.resolve([]) },
  });
}

function stubWebCodecs(): void {
  vi.stubGlobal('VideoEncoder', {
    isConfigSupported: () => Promise.resolve({ supported: true }),
  });
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: () => Promise.resolve({ supported: true }),
  });
  vi.stubGlobal('VideoFrame', FakeVideoFrame);
  vi.stubGlobal('AudioData', FakeAudioData);
}

function fakeEncodeDeps() {
  const muxer: MuxerLike & { videoChunks: number; audioChunks: number; finalized: boolean } = {
    videoChunks: 0,
    audioChunks: 0,
    finalized: false,
    target: { buffer: new Uint8Array([0, 1, 2, 3]).buffer },
    addVideoChunk() {
      this.videoChunks += 1;
    },
    addAudioChunk() {
      this.audioChunks += 1;
    },
    finalize() {
      this.finalized = true;
    },
  };
  const captured: { videoConfig: VideoEncoderConfig | null } = { videoConfig: null };
  const deps = {
    createVideoEncoder: (
      config: VideoEncoderConfig,
      output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void,
    ): VideoEncoderLike => {
      captured.videoConfig = config;
      return {
        encodeQueueSize: 0,
        configure: () => undefined,
        encode: () => {
          output({} as EncodedVideoChunk);
        },
        flush: () => Promise.resolve(),
        close: () => undefined,
      };
    },
    createAudioEncoder: (
      _config: AudioEncoderConfig,
      output: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void,
    ): AudioEncoderLike => ({
      encodeQueueSize: 0,
      configure: () => undefined,
      encode: () => {
        output({} as EncodedAudioChunk);
      },
      flush: () => Promise.resolve(),
      close: () => undefined,
    }),
    createMuxer: () => muxer,
  };
  return { deps, muxer, captured };
}

async function renderDialog(project: Project) {
  const backend = new MockBackend();
  backend.seedLoadedAudio(project.audio.durationSec);
  await bindSettings(backend, await backend.getSettings());
  useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });
  const onOpenChange = vi.fn();
  render(
    <BackendContext value={backend}>
      <VideoExportDialog open onOpenChange={onOpenChange} project={project} />
    </BackendContext>,
  );
  return { backend, onOpenChange };
}

beforeEach(() => {
  useSettingsStore.setState({ settings: DEFAULT_SETTINGS });
  useProjectStore.getState().close();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('videoExportFileName / joinExportPath', () => {
  it('builds the default file name and joins paths with the folder separator', () => {
    expect(videoExportFileName('Mein Song')).toBe('Mein Song Karaoke.mp4');
    expect(videoExportFileName('a/b:c')).toBe('a_b_c Karaoke.mp4');
    expect(joinExportPath('C:\\Videos', 'x.mp4')).toBe('C:\\Videos\\x.mp4');
    expect(joinExportPath('/videos/', 'x.mp4')).toBe('/videos/x.mp4');
    expect(joinExportPath('', 'x.mp4')).toBe('x.mp4');
  });
});

describe('VideoExportDialog', () => {
  it('returns focus to the opener when the dialog closes', async () => {
    const user = userEvent.setup();
    const project = createDemoProject();
    const backend = new MockBackend();
    backend.seedLoadedAudio(project.audio.durationSec);
    await bindSettings(backend, await backend.getSettings());
    useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });
    // Same conditional mount as the Inspector: the dialog exists only while open.
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open Export
          </button>
          {open && <VideoExportDialog open onOpenChange={setOpen} project={project} />}
        </>
      );
    }
    render(
      <BackendContext value={backend}>
        <Harness />
      </BackendContext>,
    );
    const trigger = screen.getByRole('button', { name: 'Open Export' });
    await user.click(trigger);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(trigger).toHaveFocus();
  });

  it('shows the unsupported hint and disables export without WebCodecs', async () => {
    const project = createDemoProject();
    await renderDialog(project);
    expect(await screen.findByText(/WebCodecs/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Video' })).toBeDisabled();
  });

  it('caps a selection above the supported maximum instead of failing', async () => {
    // 720p encodes fine, the chosen 1080p does not: the hint names the cap
    // and the export runs at 720p rather than erroring.
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: (config: VideoEncoderConfig) =>
        Promise.resolve({ supported: config.width <= 1280 }),
    });
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: () => Promise.resolve({ supported: true }),
    });
    vi.stubGlobal('VideoFrame', FakeVideoFrame);
    vi.stubGlobal('AudioData', FakeAudioData);
    stubCanvasContext();
    const { deps, captured } = fakeEncodeDeps();
    const user = userEvent.setup();
    const base = createDemoProject();
    const project: Project = { ...base, audio: { ...base.audio, durationSec: 2 } };
    const backend = new MockBackend();
    backend.seedLoadedAudio(2);
    await bindSettings(backend, await backend.getSettings());
    useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });
    const onOpenChange = vi.fn();
    render(
      <BackendContext value={backend}>
        <VideoExportDialog
          open
          onOpenChange={onOpenChange}
          project={project}
          encodeDepsOverride={deps}
        />
      </BackendContext>,
    );
    const exportButton = await screen.findByRole('button', { name: 'Export Video' });
    await waitFor(() => {
      expect(exportButton).not.toBeDisabled();
    });
    await user.click(screen.getByRole('radio', { name: '1080p' }));
    expect(await screen.findByText(/supports at most 720p/)).toBeInTheDocument();
    await user.click(exportButton);
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(captured.videoConfig?.width).toBe(1280);
    expect(captured.videoConfig?.height).toBe(720);
    expect(screen.queryByText(/lower resolution/i)).toBeNull();
  });

  it('re-probes at the selected fps and updates the resolution cap', async () => {
    // 1080p encodes at 30 fps but not at 60 fps; 720p encodes at any rate.
    const probedFramerates: number[] = [];
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: (config: VideoEncoderConfig) => {
        probedFramerates.push(config.framerate ?? 30);
        return Promise.resolve({
          supported: config.width <= 1280 || (config.framerate ?? 30) <= 30,
        });
      },
    });
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: () => Promise.resolve({ supported: true }),
    });
    vi.stubGlobal('VideoFrame', FakeVideoFrame);
    vi.stubGlobal('AudioData', FakeAudioData);
    const project = createDemoProject();
    await renderDialog(project);
    const user = userEvent.setup();
    const exportButton = await screen.findByRole('button', { name: 'Export Video' });
    await waitFor(() => {
      expect(exportButton).not.toBeDisabled();
    });
    // At the default 30 fps the selected 1080p is supported, so no cap hint.
    await user.click(screen.getByRole('radio', { name: '1080p' }));
    expect(screen.queryByText(/supports at most/)).toBeNull();

    await user.click(screen.getByRole('radio', { name: '60' }));
    expect(await screen.findByText(/supports at most 720p/)).toBeInTheDocument();
    expect(probedFramerates).toContain(60);

    await user.click(screen.getByRole('radio', { name: '30' }));
    await waitFor(() => {
      expect(screen.queryByText(/supports at most/)).toBeNull();
    });
  });

  it('stays blocked when no offered size has an encoder', async () => {
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: () => Promise.resolve({ supported: false }),
    });
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: () => Promise.resolve({ supported: true }),
    });
    vi.stubGlobal('VideoFrame', FakeVideoFrame);
    vi.stubGlobal('AudioData', FakeAudioData);
    const project = createDemoProject();
    await renderDialog(project);
    expect(await screen.findByText(/WebCodecs/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Video' })).toBeDisabled();
    expect(screen.queryByText(/supports at most/)).toBeNull();
  });

  it('caps the export at the highest supported size below the selection', async () => {
    // 720p (the persisted default selection) has no encoder, 480p does.
    vi.stubGlobal('VideoEncoder', {
      isConfigSupported: (config: VideoEncoderConfig) =>
        Promise.resolve({ supported: config.width <= 854 }),
    });
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: () => Promise.resolve({ supported: true }),
    });
    vi.stubGlobal('VideoFrame', FakeVideoFrame);
    vi.stubGlobal('AudioData', FakeAudioData);
    stubCanvasContext();
    const { deps, captured } = fakeEncodeDeps();
    const user = userEvent.setup();
    const base = createDemoProject();
    const project: Project = { ...base, audio: { ...base.audio, durationSec: 2 } };
    const backend = new MockBackend();
    backend.seedLoadedAudio(2);
    await bindSettings(backend, await backend.getSettings());
    useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });
    const onOpenChange = vi.fn();
    render(
      <BackendContext value={backend}>
        <VideoExportDialog
          open
          onOpenChange={onOpenChange}
          project={project}
          encodeDepsOverride={deps}
        />
      </BackendContext>,
    );

    expect(await screen.findByText(/supports at most 480p/)).toBeInTheDocument();
    const exportButton = screen.getByRole('button', { name: 'Export Video' });
    await waitFor(() => {
      expect(exportButton).not.toBeDisabled();
    });
    await user.click(exportButton);
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(captured.videoConfig?.width).toBe(854);
    expect(captured.videoConfig?.height).toBe(480);
    expect(backend.getMockExportedFile('/songs/Nachtlicht Karaoke.mp4')).toBeInstanceOf(Uint8Array);
  });

  it('exports an MP4 to the default folder beside the project and remembers settings', async () => {
    stubWebCodecs();
    stubCanvasContext();
    const { deps, muxer } = fakeEncodeDeps();
    const user = userEvent.setup();
    const base = createDemoProject();
    // Keep the offline render short (4 s of frames) for the test.
    const project: Project = { ...base, audio: { ...base.audio, durationSec: 4 } };
    const backend = new MockBackend();
    backend.seedLoadedAudio(4);
    await bindSettings(backend, await backend.getSettings());
    useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });
    const onOpenChange = vi.fn();
    render(
      <BackendContext value={backend}>
        <VideoExportDialog
          open
          onOpenChange={onOpenChange}
          project={project}
          encodeDepsOverride={deps}
        />
      </BackendContext>,
    );

    const exportButton = await screen.findByRole('button', { name: 'Export Video' });
    await waitFor(() => {
      expect(exportButton).not.toBeDisabled();
    });
    expect(screen.getByText('Sound: AAC at 320 kbit/s (very good)')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: '480p' }));
    await user.click(screen.getByRole('radio', { name: '25' }));
    await user.click(exportButton);

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    const dest = '/songs/Nachtlicht Karaoke.mp4';
    const written = backend.getMockExportedFile(dest);
    expect(written).toBeInstanceOf(Uint8Array);
    expect((written as Uint8Array).byteLength).toBe(4);
    expect(muxer.finalized).toBe(true);
    expect(muxer.videoChunks).toBe(100); // 4 s at 25 fps
    expect(muxer.audioChunks).toBeGreaterThan(0);
    expect(backend.calls).toContain('audioExportPrepare');
    expect(useSettingsStore.getState().settings.videoExportResolution).toBe('p480');
    expect(useSettingsStore.getState().settings.videoExportFps).toBe(25);
  });

  // Renders the dialog with the audio fetch gated, so the export stays in
  // the rendering phase until the test releases it (via finish or cancel).
  async function renderGatedDialog() {
    stubWebCodecs();
    stubCanvasContext();
    const { deps } = fakeEncodeDeps();
    let releaseAudio: () => void = () => undefined;
    const audioGate = new Promise<void>((resolve) => {
      releaseAudio = resolve;
    });
    const base = createDemoProject();
    const project: Project = { ...base, audio: { ...base.audio, durationSec: 2 } };
    const backend = new MockBackend();
    backend.seedLoadedAudio(2);
    await bindSettings(backend, await backend.getSettings());
    useProjectStore.getState().open(project, { filePath: '/songs/Nachtlicht.lwh' });
    const onOpenChange = vi.fn();
    render(
      <BackendContext value={backend}>
        <VideoExportDialog
          open
          onOpenChange={onOpenChange}
          project={project}
          encodeDepsOverride={{
            ...deps,
            fetchAudioChunk: (_start, count) => audioGate.then(() => new Float32Array(count * 2)),
          }}
        />
      </BackendContext>,
    );
    const exportButton = await screen.findByRole('button', { name: 'Export Video' });
    await waitFor(() => {
      expect(exportButton).not.toBeDisabled();
    });
    return { backend, onOpenChange, releaseAudio, exportButton };
  }

  function expectExportControlsDisabled(): void {
    expect(screen.getByRole('radio', { name: '720p' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: '1080p' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: '30' })).toBeDisabled();
    expect(screen.getByLabelText('Destination Folder')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose Folder…' })).toBeDisabled();
    expect(screen.getByLabelText('File Name')).toBeDisabled();
  }

  function expectExportControlsEnabled(): void {
    expect(screen.getByRole('radio', { name: '720p' })).not.toBeDisabled();
    expect(screen.getByRole('radio', { name: '1080p' })).not.toBeDisabled();
    expect(screen.getByRole('radio', { name: '30' })).not.toBeDisabled();
    expect(screen.getByLabelText('Destination Folder')).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose Folder…' })).not.toBeDisabled();
    expect(screen.getByLabelText('File Name')).not.toBeDisabled();
  }

  it('disables the export controls while rendering and re-enables them after cancel', async () => {
    const user = userEvent.setup();
    const { onOpenChange, releaseAudio, exportButton } = await renderGatedDialog();
    expectExportControlsEnabled();

    await user.click(exportButton);
    const cancelButton = await screen.findByRole('button', { name: 'Cancel Export' });
    expect(cancelButton).not.toBeDisabled();
    expectExportControlsDisabled();

    await user.click(cancelButton);
    releaseAudio();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Export Video' })).not.toBeDisabled();
    });
    expectExportControlsEnabled();
    // Cancelling the render keeps the dialog open; only finishing closes it.
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: '720p' })).toHaveAttribute('aria-checked', 'true');
  });

  it('re-enables the export controls after a finished render', async () => {
    const user = userEvent.setup();
    const { backend, onOpenChange, releaseAudio, exportButton } = await renderGatedDialog();

    await user.click(exportButton);
    await screen.findByRole('button', { name: 'Cancel Export' });
    expectExportControlsDisabled();

    releaseAudio();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(backend.getMockExportedFile('/songs/Nachtlicht Karaoke.mp4')).toBeInstanceOf(Uint8Array);
    await waitFor(() => {
      expectExportControlsEnabled();
    });
  });
});
