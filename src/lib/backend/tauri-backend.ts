import { Channel, invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { debug, error, info, warn } from '@tauri-apps/plugin-log';
import { AUDIO_PICKER_EXTENSIONS } from '@/lib/audio/formats';
import { platformFromUserAgent } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import type { Grid, SongLanguage } from '@/lib/project/types';
import {
  commands,
  type AnalysisProgress,
  type AudioImportResult_Serialize,
  type GridAnalysis as BindingsGridAnalysis,
  type ImportProgress,
  type LinePhonetics,
  type PlaybackStatus as BindingsPlaybackStatus,
  type StructureAnalysis as BindingsStructureAnalysis,
} from './bindings';
import { TauriMenu } from './tauri-menu';
import type {
  AppFolder,
  AppInfo,
  AudioDeviceInfo,
  AudioImportResult,
  Backend,
  DeviceChangedPayload,
  FileDropEvent,
  GridAnalysis,
  LogLevel,
  LoopRange,
  MetronomeSettings,
  PlaybackStatus,
  PlaybackSubscription,
  Settings,
  SettingsPatch,
  StageSnapshot,
  StructureAnalysis,
  SystemAppearance,
  Unlisten,
  WindowKind,
} from './types';

/** Event emitted by Rust after every settings change (`SETTINGS_CHANGED_EVENT`). */
const SETTINGS_CHANGED = 'settings://changed';
/** Event emitted by the audio engine on output device switches or loss. */
const AUDIO_DEVICE_CHANGED = 'audio://device-changed';
/** Main → stage window: project snapshot (S08). */
const STAGE_SNAPSHOT = 'stage://snapshot';
/** Stage → main window: please send a snapshot. */
const STAGE_REQUEST = 'stage://request';

const LOGGERS: Record<LogLevel, (message: string) => Promise<void>> = { debug, info, warn, error };

function normalizeImportResult(raw: AudioImportResult_Serialize): AudioImportResult {
  return {
    audio: {
      ...raw.audio,
      durationSec: raw.audio.durationSec ?? 0,
    },
    metadata: {
      durationSec: raw.metadata.durationSec ?? 0,
      sampleRate: raw.metadata.sampleRate,
      channels: raw.metadata.channels,
      codec: raw.metadata.codec,
      ...(raw.metadata.bitDepth !== undefined ? { bitDepth: raw.metadata.bitDepth } : {}),
      tags: {
        ...(raw.metadata.tags.title ? { title: raw.metadata.tags.title } : {}),
        ...(raw.metadata.tags.artist ? { artist: raw.metadata.tags.artist } : {}),
      },
    },
    peaks: raw.peaks,
    longAudioWarning: raw.longAudioWarning,
  };
}

function normalizeGridAnalysis(raw: BindingsGridAnalysis): GridAnalysis {
  return {
    bpm: raw.bpm ?? 0,
    beatsPerBar: raw.beatsPerBar,
    beatUnit: raw.beatUnit,
    firstDownbeatSec: raw.firstDownbeatSec ?? 0,
    confidence: raw.confidence ?? 0,
    bpmCandidates: raw.bpmCandidates.map((c) => ({
      bpm: c.bpm ?? 0,
      score: c.score ?? 0,
    })),
    tempoStability: raw.tempoStability ?? 0,
    tempoSegments: (raw.tempoSegments ?? []).map((s) => ({
      startBar: s.startBar,
      bpm: s.bpm ?? 0,
      startSec: s.startSec ?? 0,
    })),
  };
}

function normalizeStructureAnalysis(raw: BindingsStructureAnalysis): StructureAnalysis {
  return {
    sections: raw.sections.map((s) => ({
      kind: s.kind,
      startBar: s.startBar,
      barCount: s.barCount,
      confidence: s.confidence ?? 0,
      clusterId: s.clusterId ?? null,
    })),
    vocalSpace: raw.vocalSpace.map((v) => v ?? 0),
    totalBars: raw.totalBars,
    key: raw.key
      ? {
          root: raw.key.root,
          mode: raw.key.mode,
          confidence: raw.key.confidence ?? 0,
        }
      : null,
  };
}

function normalizePlaybackStatus(raw: BindingsPlaybackStatus): PlaybackStatus {
  return {
    state: raw.state,
    positionSec: raw.positionSec ?? 0,
    durationSec: raw.durationSec ?? 0,
    loop: {
      startSec: raw.loop.startSec ?? 0,
      endSec: raw.loop.endSec ?? 0,
      enabled: raw.loop.enabled,
    },
    countInSec: raw.countInSec ?? 0,
  };
}

function windowKindOf(label: string): WindowKind {
  return label === 'settings' || label === 'stage' ? label : 'main';
}

/** Backend talking to the Rust side through the generated, typed IPC bindings. */
export class TauriBackend implements Backend {
  readonly kind = 'tauri' as const;
  readonly window: WindowKind;
  private menu: TauriMenu | null = null;

  constructor() {
    this.window = windowKindOf(getCurrentWindow().label);
  }

  appInfo(): Promise<AppInfo> {
    return commands.appInfo();
  }

  systemAppearance(): Promise<SystemAppearance> {
    return commands.systemAppearance();
  }

  async openFolder(folder: AppFolder): Promise<void> {
    await commands.appOpenFolder(folder);
  }

  quit(): Promise<void> {
    return commands.appQuit();
  }

  getSettings(): Promise<Settings> {
    return commands.settingsGet();
  }

  updateSettings(patch: SettingsPatch): Promise<Settings> {
    return commands.settingsUpdate(patch);
  }

  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten> {
    return listen<Settings>(SETTINGS_CHANGED, (event) => {
      listener(event.payload);
    });
  }

  async openSettingsWindow(): Promise<void> {
    await commands.settingsWindowOpen();
  }

  async openStageWindow(): Promise<void> {
    await commands.stageWindowOpen();
  }

  publishStageSnapshot(snapshot: StageSnapshot): Promise<void> {
    return emitTo('stage', STAGE_SNAPSHOT, snapshot);
  }

  onStageSnapshot(listener: (snapshot: StageSnapshot) => void): Promise<Unlisten> {
    return listen<StageSnapshot>(STAGE_SNAPSHOT, (event) => {
      listener(event.payload);
    });
  }

  requestStageSnapshot(): Promise<void> {
    return emitTo('main', STAGE_REQUEST);
  }

  onStageSnapshotRequest(listener: () => void): Promise<Unlisten> {
    return listen(STAGE_REQUEST, () => {
      listener();
    });
  }

  async pickAudioFile(filterName: string): Promise<string | null> {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: filterName, extensions: [...AUDIO_PICKER_EXTENSIONS] }],
    });
    return typeof selected === 'string' ? selected : null;
  }

  async importAudio(
    path: string,
    onProgress?: (progress: ImportProgress) => void,
  ): Promise<AudioImportResult> {
    const channel = new Channel<ImportProgress>();
    if (onProgress) {
      channel.onmessage = onProgress;
    }
    const raw = await commands.audioImport(path, channel);
    return normalizeImportResult(raw);
  }

  cancelAudioImport(): Promise<void> {
    return commands.audioImportCancel();
  }

  async getAudioPeaks(level: number): Promise<Int16Array> {
    const buffer = await invoke<ArrayBuffer>('audio_peaks', { level });
    return new Int16Array(buffer);
  }

  getAudioDevices(): Promise<AudioDeviceInfo[]> {
    return commands.audioDevices();
  }

  async setAudioDevice(deviceId: string | null): Promise<void> {
    await commands.audioSetDevice(deviceId);
  }

  onAudioDeviceChanged(listener: (payload: DeviceChangedPayload) => void): Promise<Unlisten> {
    return listen<DeviceChangedPayload>(AUDIO_DEVICE_CHANGED, (event) => {
      listener(event.payload);
    });
  }

  async playbackPlay(): Promise<void> {
    await commands.playbackPlay();
  }

  async playbackPlayCountIn(bars: number): Promise<void> {
    await commands.playbackPlayCountIn(bars);
  }

  async playbackPause(): Promise<void> {
    await commands.playbackPause();
  }

  async playbackSeek(positionSec: number): Promise<void> {
    await commands.playbackSeek(positionSec);
  }

  async playbackSetLoop(loopRange: LoopRange): Promise<void> {
    await commands.playbackSetLoop(loopRange);
  }

  async playbackSetVolume(volume: number): Promise<void> {
    await commands.playbackSetVolume(volume);
  }

  async subscribePlayback(
    listener: (status: PlaybackStatus) => void,
  ): Promise<PlaybackSubscription> {
    let active = true;
    const channel = new Channel<BindingsPlaybackStatus>();
    channel.onmessage = (raw) => {
      if (active) listener(normalizePlaybackStatus(raw));
    };
    const initial = normalizePlaybackStatus(await commands.playbackSubscribe(channel));
    return {
      initial,
      unlisten: () => {
        active = false;
        channel.onmessage = () => undefined;
      },
    };
  }

  async analyzeGrid(onProgress?: (progress: AnalysisProgress) => void): Promise<GridAnalysis> {
    const channel = new Channel<AnalysisProgress>();
    if (onProgress) {
      channel.onmessage = onProgress;
    }
    return normalizeGridAnalysis(await commands.analysisGrid(channel));
  }

  async analyzeStructure(
    grid: Grid,
    onProgress?: (progress: AnalysisProgress) => void,
  ): Promise<StructureAnalysis> {
    const channel = new Channel<AnalysisProgress>();
    if (onProgress) {
      channel.onmessage = onProgress;
    }
    return normalizeStructureAnalysis(await commands.analysisStructure(grid, channel));
  }

  cancelAnalysis(): Promise<void> {
    return commands.analysisCancel();
  }

  async engineSetGrid(grid: Grid | null): Promise<void> {
    await commands.engineSetGrid(grid);
  }

  async engineSetMetronome(settings: MetronomeSettings): Promise<void> {
    await commands.engineSetMetronome({ enabled: settings.enabled, volume: settings.volume });
  }

  analyzeLines(language: SongLanguage, lines: string[]): Promise<LinePhonetics[]> {
    return commands.phoneticsAnalyzeLines(language, lines);
  }

  onFileDrop(listener: (event: FileDropEvent) => void): Promise<Unlisten> {
    return getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === 'enter') listener({ type: 'enter', paths: payload.paths });
      else if (payload.type === 'over') listener({ type: 'over' });
      else if (payload.type === 'drop') listener({ type: 'drop', paths: payload.paths });
      else listener({ type: 'leave' });
    });
  }

  showWindow(): Promise<void> {
    return getCurrentWindow().show();
  }

  closeWindow(): Promise<void> {
    return getCurrentWindow().close();
  }

  setWindowTitle(title: string): Promise<void> {
    return getCurrentWindow().setTitle(title);
  }

  async toggleFullscreen(): Promise<void> {
    const window = getCurrentWindow();
    await window.setFullscreen(!(await window.isFullscreen()));
  }

  isFullscreen(): Promise<boolean> {
    return getCurrentWindow().isFullscreen();
  }

  minimizeWindow(): Promise<void> {
    return getCurrentWindow().minimize();
  }

  toggleMaximizeWindow(): Promise<void> {
    return getCurrentWindow().toggleMaximize();
  }

  setMenu(items: MenuItemSpec[], onAction: (id: CommandId) => void): Promise<void> {
    this.menu ??= new TauriMenu(platformFromUserAgent(globalThis.navigator.userAgent));
    return this.menu.set(items, onAction);
  }

  log(level: LogLevel, message: string): void {
    void LOGGERS[level](message).catch(() => undefined);
  }
}
