import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fileNameFromPath,
  isSupportedAudioPath,
  pickDroppedAudioPath,
  stripFileExtension,
} from '@/lib/audio/formats';
import { platformFromUserAgent } from '@/lib/platform';
import { createDemoProject } from '@/lib/demo/demo-project';
import { createProjectFromAudioImport, type Grid, type Project } from '@/lib/project/types';
import { WORST_CASE_TAKE_FILES, createWorstCaseProject } from '@/lib/demo/worst-case';
import { DEFAULT_SETTINGS } from './defaults';
import { MockBackend, applySettingsPatch, mockTakesDir } from './mock-backend';
import { createBackend } from './select';
import { TauriBackend } from './tauri-backend';

const mockInvoke = vi.fn();
const mockDialogOpen = vi.fn();
const mockOnDragDropEvent = vi.fn();
const mockListen = vi.fn();
const mockWarn = vi.fn((..._args: unknown[]) => Promise.resolve());

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'main' }),
}));

vi.mock('@tauri-apps/plugin-log', () => ({
  debug: vi.fn(() => Promise.resolve()),
  info: vi.fn(() => Promise.resolve()),
  warn: (...args: unknown[]) => mockWarn(...args),
  error: vi.fn(() => Promise.resolve()),
}));

vi.mock('@tauri-apps/api/core', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    invoke: (...args: unknown[]) => mockInvoke(...args) as Promise<unknown>,
    Channel: class MockChannel {
      onmessage: (msg: unknown) => void = () => undefined;
    },
  };
});

vi.mock('@tauri-apps/api/event', () => ({
  listen: (...args: unknown[]) => mockListen(...args) as Promise<unknown>,
}));

vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: (...args: unknown[]) => mockOnDragDropEvent(...args) as Promise<unknown>,
  }),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => mockDialogOpen(...args) as Promise<unknown>,
}));

afterEach(() => {
  mockInvoke.mockReset();
  mockDialogOpen.mockReset();
  mockOnDragDropEvent.mockReset();
  mockListen.mockReset();
  mockWarn.mockReset();
  mockWarn.mockImplementation(() => Promise.resolve());
});

describe('createBackend', () => {
  it('uses the mock outside Tauri and the IPC backend inside', async () => {
    expect(await createBackend(false)).toBeInstanceOf(MockBackend);
    expect(await createBackend(true)).toBeInstanceOf(TauriBackend);
    expect((await createBackend(false)).kind).toBe('mock');
  });

  it('picks the mock in jsdom by default and the settings window by route', async () => {
    expect((await createBackend()).kind).toBe('mock');
    globalThis.location.hash = '#/settings';
    expect((await createBackend(false)).window).toBe('settings');
    globalThis.location.hash = '';
  });

  it('seeds the worst-case demo take file so ?demo=worst shows no missing take (S16/B37)', async () => {
    globalThis.history.pushState({}, '', '/?demo=worst');
    try {
      const backend = await createBackend(false);
      if (!(backend instanceof MockBackend)) throw new Error('expected the mock backend');
      const mock = backend;
      const project = createWorstCaseProject();
      const dir = mockTakesDir(project.id, null);
      expect(WORST_CASE_TAKE_FILES).toEqual([`${dir}/demo-take-01.wav`]);
      for (const take of project.takes) {
        const path = `${dir}/${take.fileName}`;
        expect(mock.hasTakeFile(path)).toBe(true);
        await expect(backend.setTakesMix([{ take, path }])).resolves.toEqual([]);
        await expect(backend.getTakePeaks(path)).resolves.toHaveLength(256);
      }
    } finally {
      globalThis.history.pushState({}, '', '/');
    }
  });
});

describe('TauriBackend audio wrappers', () => {
  it('normalizes generated specta floats and reads binary peak levels', async () => {
    const tauri = new TauriBackend();
    const rawPeaks = new Int16Array([-12000, 14000, 7500]);
    mockInvoke.mockResolvedValueOnce({
      audio: {
        path: 'C:/Beats/Test.mp3',
        fileName: 'Test.mp3',
        hash: 'blake3:abc',
        durationSec: null,
        sampleRate: 44100,
        channels: 2,
      },
      metadata: {
        durationSec: null,
        sampleRate: 44100,
        channels: 2,
        codec: 'mp3',
        tags: { title: 'Test Tag' },
      },
      peaks: {
        sampleRate: 44100,
        totalFrames: 128,
        levels: [{ level: 0, framesPerBucket: 128, bucketCount: 1 }],
      },
      longAudioWarning: false,
    });
    const imported = await tauri.importAudio('C:/Beats/Test.mp3');
    expect(imported.audio.durationSec).toBe(0);
    expect(imported.metadata.tags.title).toBe('Test Tag');

    mockInvoke.mockResolvedValueOnce(rawPeaks.buffer);
    const peaks = await tauri.getAudioPeaks(0);
    expect(Array.from(peaks)).toEqual([-12000, 14000, 7500]);
  });

  it('passes audio extension filter to dialog plugin and translates drag-drop events', async () => {
    const tauri = new TauriBackend();
    mockDialogOpen.mockResolvedValueOnce('C:/Beats/track.flac');
    expect(await tauri.pickAudioFile('Audio')).toBe('C:/Beats/track.flac');
    expect(mockDialogOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        multiple: false,
        filters: [expect.objectContaining({ name: 'Audio' })],
      }),
    );

    const dropCb = vi.fn();
    mockOnDragDropEvent.mockImplementationOnce((cb: (ev: { payload: unknown }) => void) => {
      cb({ payload: { type: 'drop', paths: ['C:/Beats/track.wav'], position: { x: 0, y: 0 } } });
      return Promise.resolve(() => undefined);
    });
    await tauri.onFileDrop(dropCb);
    expect(dropCb).toHaveBeenCalledWith({ type: 'drop', paths: ['C:/Beats/track.wav'] });
  });
});

describe('MockBackend', () => {
  it('reports the package version and applies overrides', async () => {
    const info = await new MockBackend({ info: { arch: 'aarch64' } }).appInfo();
    expect(info.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(info.arch).toBe('aarch64');
    expect(info.portable).toBe(false);
  });

  it('returns copies so callers cannot mutate its state', async () => {
    const backend = new MockBackend();
    const first = await backend.appInfo();
    first.arch = 'changed';
    expect((await backend.appInfo()).arch).toBe('demo');
  });

  it('notifies listeners about settings changes', async () => {
    const backend = new MockBackend();
    const listener = vi.fn();
    const unlisten = await backend.onSettingsChanged(listener);
    await backend.updateSettings({ uiLanguage: 'de' });
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ uiLanguage: 'de' }));
    unlisten();
    await backend.updateSettings({ uiLanguage: 'en' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('simulates multi-stage audio import, peak pyramid fetch, and playback status updates', async () => {
    const backend = new MockBackend();
    const stages: string[] = [];
    const subListener = vi.fn();
    const sub = await backend.subscribePlayback(subListener);
    expect(sub.initial.state).toBe('stopped');

    const imported = await backend.importAudio('/music/Midnight_Beat.wav', (p) =>
      stages.push(p.stage),
    );
    expect(stages).toEqual(['hashing', 'decoding', 'resampling', 'buildingPeaks']);
    expect(imported.peaks.levels.length).toBeGreaterThan(1);

    const topLevel = imported.peaks.levels[imported.peaks.levels.length - 1];
    expect(topLevel).toBeDefined();
    if (!topLevel) return;
    const peaks = await backend.getAudioPeaks(topLevel.level);
    expect(peaks.length).toBe(topLevel.bucketCount * 3);

    await backend.playbackPlay();
    expect(subListener).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'playing' }));
    await backend.playbackPause();
    expect(subListener).toHaveBeenLastCalledWith(expect.objectContaining({ state: 'paused' }));
    sub.unlisten();
  });

  it('uses the ML analyser only when enabled, supported and installed (S14)', async () => {
    const backend = new MockBackend({ mlDownloadStepMs: 0 });
    await backend.importAudio('/music/beat.wav');
    expect((await backend.analyzeGrid()).method).toBe('dsp');
    await backend.updateSettings({ mlAnalysisEnabled: true, mlModelVariant: 'final0' });
    // Enabled but not installed → unchanged DSP behaviour.
    expect((await backend.analyzeGrid()).method).toBe('dsp');
    const progress: number[] = [];
    await backend.mlInstallModel('final0', (p) => progress.push(p.receivedBytes));
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(83_164_295);
    expect((await backend.analyzeGrid()).method).toBe('final0');
    await backend.updateSettings({ mlModelVariant: 'small0' });
    expect((await backend.analyzeGrid()).method).toBe('dsp');
    await backend.mlRemoveModel('final0');
    await backend.updateSettings({ mlModelVariant: 'final0' });
    expect((await backend.analyzeGrid()).method).toBe('dsp');

    const unsupported = new MockBackend({ mlSupported: false, mlInstalled: ['small0'] });
    await unsupported.importAudio('/music/beat.wav');
    await unsupported.updateSettings({ mlAnalysisEnabled: true });
    expect((await unsupported.analyzeGrid()).method).toBe('dsp');
    await expect(unsupported.mlInstallModel('final0')).rejects.toMatchObject({
      code: 'mlUnavailable',
    });
  });

  it('supports device selection and device-lost pause notifications', async () => {
    const backend = new MockBackend();
    await backend.importAudio('/music/beat.wav');
    const devices = await backend.getAudioDevices();
    expect(devices.length).toBe(2);

    const deviceListener = vi.fn();
    const unlisten = await backend.onAudioDeviceChanged(deviceListener);
    await backend.playbackPlay();
    backend.emitDeviceChanged({
      deviceId: 'mock-default',
      deviceName: 'Studio Output (Demo)',
      reason: 'deviceLost',
      paused: true,
    });
    expect(deviceListener).toHaveBeenCalledWith(
      expect.objectContaining({ reason: 'deviceLost', paused: true }),
    );
    unlisten();
  });
});

describe('applySettingsPatch', () => {
  it('clamps like Rust and keeps untouched fields', () => {
    const next = applySettingsPatch(DEFAULT_SETTINGS, {
      uiScale: 500,
      editorFontSize: 3,
      audioOutputDevice: 'dev-1',
      panelLayout: { ...DEFAULT_SETTINGS.panelLayout, sidebarWidth: 10 },
    });
    expect(next.uiScale).toBe(200);
    expect(next.editorFontSize).toBe(14);
    expect(next.audioOutputDevice).toBe('dev-1');
    expect(next.panelLayout.sidebarWidth).toBe(180);
    expect(next.uiLanguage).toBe('system');
  });

  it('sanitizes the karaoke video export settings like Rust', () => {
    expect(DEFAULT_SETTINGS.videoExportDir).toBeNull();
    expect(DEFAULT_SETTINGS.videoExportResolution).toBe('p720');
    expect(DEFAULT_SETTINGS.videoExportFps).toBe(30);
    const next = applySettingsPatch(DEFAULT_SETTINGS, {
      videoExportDir: '  C:\\Videos  ',
      videoExportResolution: 'p1080',
      videoExportFps: 17,
    });
    expect(next.videoExportDir).toBe('C:\\Videos');
    expect(next.videoExportResolution).toBe('p1080');
    expect(next.videoExportFps).toBe(30);
    const cleared = applySettingsPatch(next, { videoExportDir: null, videoExportFps: 60 });
    expect(cleared.videoExportDir).toBeNull();
    expect(cleared.videoExportFps).toBe(60);
  });
});

describe('audio format helpers and project builder', () => {
  it('detects supported extensions and rejects non-audio files', () => {
    expect(isSupportedAudioPath('C:\\Music\\beat.MP3')).toBe(true);
    expect(isSupportedAudioPath('/tmp/beat.opus')).toBe(true);
    expect(isSupportedAudioPath('/tmp/lyrics.txt')).toBe(false);
    expect(pickDroppedAudioPath(['/tmp/notes.txt', '/tmp/cover.png'])).toEqual({
      kind: 'unsupported',
      fileName: 'notes.txt',
    });
    expect(pickDroppedAudioPath(['/tmp/notes.txt', '/tmp/beat.flac'])).toEqual({
      kind: 'audio',
      path: '/tmp/beat.flac',
    });
    expect(fileNameFromPath('C:\\Beats\\Summer.aiff')).toBe('Summer.aiff');
    expect(stripFileExtension('Summer.Beat.wav')).toBe('Summer.Beat');
  });

  it('creates an untitled project with tag title or filename stem fallback', () => {
    const baseAudio = {
      path: 'C:/Beats/Dark_Trap_140.mp3',
      fileName: 'Dark_Trap_140.mp3',
      hash: 'blake3:123',
      durationSec: 180,
      sampleRate: 44100,
      channels: 2,
    };
    const withoutTags = createProjectFromAudioImport(
      {
        audio: baseAudio,
        metadata: { durationSec: 180, sampleRate: 44100, channels: 2, codec: 'mp3', tags: {} },
        peaks: { sampleRate: 44100, totalFrames: 180 * 44100, levels: [] },
        longAudioWarning: false,
      },
      'de',
      new Date('2026-12-09T12:00:00Z'),
    );
    expect(withoutTags.meta.title).toBe('Dark_Trap_140');
    expect(withoutTags.meta.songLanguage).toBe('de');
    expect(withoutTags.grid).toBeNull();
    expect(withoutTags.sections).toEqual([]);

    const withTags = createProjectFromAudioImport(
      {
        audio: baseAudio,
        metadata: {
          durationSec: 180,
          sampleRate: 44100,
          channels: 2,
          codec: 'mp3',
          tags: { title: 'Midnight Haze', artist: 'Kira' },
        },
        peaks: { sampleRate: 44100, totalFrames: 180 * 44100, levels: [] },
        longAudioWarning: false,
      },
      'en',
    );
    expect(withTags.meta.title).toBe('Midnight Haze');
    expect(withTags.meta.artist).toBe('Kira');
  });
});

describe('platformFromUserAgent', () => {
  it.each([
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['SomethingElse/1.0', 'linux'],
  ] as const)('%s → %s', (ua, platform) => {
    expect(platformFromUserAgent(ua)).toBe(platform);
  });
});

// Raw IPC project as Rust would serialize it (specta floats are `number | null`).
function rawIpcProject(grid: Record<string, unknown> | null): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'proj-grid-test',
    meta: {
      title: 'Grid Test',
      songLanguage: 'de',
      keywords: [],
      createdAt: '2026-12-01T20:00:00Z',
      modifiedAt: '2026-12-09T12:00:00Z',
    },
    audio: {
      path: '/music/beat.wav',
      fileName: 'beat.wav',
      hash: 'blake3:abc',
      durationSec: 42,
      sampleRate: 44100,
      channels: 2,
    },
    grid,
    sections: [],
    notes: 'keep me',
    orphanedLyrics: [],
    takes: [],
  };
}

const RAW_VALID_GRID = {
  bpm: 120,
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.5,
  source: 'analysis',
  locked: false,
  tempoSegments: [],
};

describe('TauriBackend grid validation on load', () => {
  it('drops a grid whose bpm normalization yields 0 and warns, keeping the rest', async () => {
    const tauri = new TauriBackend();
    mockInvoke.mockResolvedValueOnce({
      project: rawIpcProject({ ...RAW_VALID_GRID, bpm: null }),
      filePath: '/songs/grid-test.lwh',
      audioStatus: 'ok',
      resolvedAudioPath: '/music/beat.wav',
      actualAudioHash: 'blake3:abc',
    });
    const result = await tauri.openProject('/songs/grid-test.lwh');
    expect(result.project.grid).toBeNull();
    expect(result.project.id).toBe('proj-grid-test');
    expect(result.project.meta.title).toBe('Grid Test');
    expect(result.project.notes).toBe('keep me');
    expect(result.project.audio.durationSec).toBe(42);
    expect(mockWarn).toHaveBeenCalledWith(
      expect.stringContaining('grid.bpm must be finite and positive'),
    );
  });

  it('drops a grid with non-monotonic segment startSec and warns', async () => {
    const tauri = new TauriBackend();
    mockInvoke.mockResolvedValueOnce({
      project: rawIpcProject({
        ...RAW_VALID_GRID,
        tempoSegments: [
          { startBar: 0, bpm: 120, startSec: 0.5 },
          { startBar: 4, bpm: 90, startSec: 0.5 },
        ],
      }),
      filePath: '/songs/grid-test.lwh',
      audioStatus: 'ok',
      resolvedAudioPath: '/music/beat.wav',
      actualAudioHash: 'blake3:abc',
    });
    const result = await tauri.openProject('/songs/grid-test.lwh');
    expect(result.project.grid).toBeNull();
    expect(mockWarn).toHaveBeenCalledWith(
      expect.stringContaining('tempo segments must have strictly increasing startSec'),
    );
  });

  it('keeps a valid grid unchanged and does not warn', async () => {
    const tauri = new TauriBackend();
    mockInvoke.mockResolvedValueOnce({
      project: rawIpcProject(RAW_VALID_GRID),
      filePath: '/songs/grid-test.lwh',
      audioStatus: 'ok',
      resolvedAudioPath: '/music/beat.wav',
      actualAudioHash: 'blake3:abc',
    });
    const result = await tauri.openProject('/songs/grid-test.lwh');
    expect(result.project.grid).toEqual({
      bpm: 120,
      beatsPerBar: 4,
      beatUnit: 4,
      firstDownbeatSec: 0.5,
      source: 'analysis',
      locked: false,
      tempoSegments: [],
    });
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('rejects an invalid detected grid analysis instead of applying it', async () => {
    const tauri = new TauriBackend();
    mockInvoke.mockResolvedValueOnce({
      bpm: null,
      beatsPerBar: 4,
      beatUnit: 4,
      firstDownbeatSec: 0.5,
      confidence: 0.9,
      bpmCandidates: [],
      tempoStability: 1,
      tempoSegments: [],
      method: 'dsp',
    });
    await expect(tauri.analyzeGrid()).rejects.toThrow('grid.bpm must be finite and positive');
  });

  it('returns a valid detected grid analysis unchanged', async () => {
    const tauri = new TauriBackend();
    mockInvoke.mockResolvedValueOnce({
      bpm: 120,
      beatsPerBar: 4,
      beatUnit: 8,
      firstDownbeatSec: 0.5,
      confidence: 0.9,
      bpmCandidates: [{ bpm: 120, score: 0.9 }],
      tempoStability: 1,
      tempoSegments: [],
      method: 'dsp',
    });
    const analysis = await tauri.analyzeGrid();
    expect(analysis.bpm).toBe(120);
    expect(analysis.beatUnit).toBe(8);
  });
});

describe('MockBackend grid validation', () => {
  function projectWithGrid(grid: Grid | null): Project {
    return { ...createDemoProject(), grid };
  }

  function invalidProject(): Project {
    const grid = createDemoProject().grid;
    if (!grid) throw new Error('demo project must carry a grid');
    return projectWithGrid({ ...grid, bpm: 0 });
  }

  async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
    return promise.then(
      () => null,
      (e: unknown) => e,
    );
  }

  it('throws when seeding a project file with an invalid grid', () => {
    const backend = new MockBackend();
    const invalid = invalidProject();
    expect(() => {
      backend.seedMockProjectFile('/songs/bad.lwh', invalid);
    }).toThrow('grid.bpm must be finite and positive');
    expect(() => {
      backend.seedMockRecovery(invalid);
    }).toThrow('grid.bpm must be finite and positive');
  });

  it('rejects saving a project with an invalid grid like Rust serialization', async () => {
    const backend = new MockBackend();
    const invalid = invalidProject();
    const rejection = await rejectionOf(backend.saveProject(invalid, '/songs/bad.lwh'));
    expect(rejection).toMatchObject({ code: 'invalidArgument' });
    expect(rejection).toBeInstanceOf(Error);
    expect((rejection as Error).message).toContain('grid.bpm must be finite and positive');
    expect(backend.getMockSavedProject('/songs/bad.lwh')).toBeUndefined();
  });

  it('rejects an invalid preset grid analysis instead of returning it', async () => {
    const backend = new MockBackend({
      gridAnalysis: {
        bpm: 0,
        beatsPerBar: 4,
        beatUnit: 4,
        firstDownbeatSec: 0.5,
        confidence: 0,
        bpmCandidates: [],
        tempoStability: 0,
        tempoSegments: [],
        method: 'dsp',
      },
    });
    await backend.importAudio('/music/beat.wav');
    const rejection = await rejectionOf(backend.analyzeGrid());
    expect(rejection).toMatchObject({ code: 'invalidArgument' });
    expect(rejection).toBeInstanceOf(Error);
    expect((rejection as Error).message).toContain('grid.bpm must be finite and positive');
  });

  it('drops an invalid grid restored from persisted demo recovery storage', async () => {
    const invalid = invalidProject();
    globalThis.localStorage.setItem(
      'lwh.demo.recovery',
      JSON.stringify([
        [invalid.id, { project: invalid, filePath: null, savedAt: '2026-12-10T08:00:00Z' }],
      ]),
    );
    try {
      const backend = new MockBackend({ persist: true });
      const result = await backend.loadRecovery(invalid.id);
      expect(result.project.grid).toBeNull();
      expect(result.project.id).toBe(invalid.id);
    } finally {
      globalThis.localStorage.removeItem('lwh.demo.recovery');
    }
  });
});
