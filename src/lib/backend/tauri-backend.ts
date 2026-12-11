import { Channel, invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { debug, error, info, warn } from '@tauri-apps/plugin-log';
import { AUDIO_PICKER_EXTENSIONS } from '@/lib/audio/formats';
import { platformFromUserAgent } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import type { Grid, Project, SongLanguage } from '@/lib/project/types';
import { validateGrid } from '@/lib/project/validation';
import {
  commands,
  type AnalysisProgress,
  type AudioImportResult_Serialize,
  type GridAnalysis as BindingsGridAnalysis,
  type ImportProgress,
  type LinePhonetics,
  type PlaybackStatus as BindingsPlaybackStatus,
  type RecordingMode,
  type RecordingResult as BindingsRecordingResult,
  type RecordingStartInfo as BindingsRecordingStartInfo,
  type RecordingStatus as BindingsRecordingStatus,
  type RhymeQuery,
  type Settings_Serialize,
  type UserLexiconEntry,
  type WordPhonetics,
  type Project_Serialize as BindingsProject,
  type ProjectOpenResult_Serialize as BindingsProjectOpenResult,
  type StructureAnalysis as BindingsStructureAnalysis,
  type UpdateInfo_Serialize,
  type UpdateProgress_Serialize,
} from './bindings';
import { TauriMenu } from './tauri-menu';
import type {
  AiProviderStatus,
  AiRunRequest,
  AiSuggestion,
  AiTestResult,
  AppFolder,
  AppInfo,
  AudioDeviceInfo,
  AudioHashCheck,
  InputDeviceInfo,
  AudioImportResult,
  Backend,
  DeviceChangedPayload,
  ExportTextOptions,
  FileDropEvent,
  GridAnalysis,
  LogLevel,
  LoopRange,
  MetronomeSettings,
  MlDownloadProgress,
  MlModelVariant,
  MlStatus,
  PlaybackStatus,
  PlaybackSubscription,
  ProjectOpenResult,
  RecentProjectEntry,
  RecoveryEntry,
  RecordingResult,
  RecordingStartInfo,
  RecordingStatus,
  RhymeSuggestion,
  Settings,
  SettingsPatch,
  StageSnapshot,
  StructureAnalysis,
  SystemAppearance,
  TakeMixInput,
  Unlisten,
  UpdateCheckResult,
  UpdateInfo,
  UpdateProgress,
  ReleaseNotes,
  WindowKind,
} from './types';
import { normalizeAiProvider, normalizeAiSuggestion, normalizeAiTestResult } from './types';

/** Event emitted by Rust after every settings change (`SETTINGS_CHANGED_EVENT`). */
const SETTINGS_CHANGED = 'settings://changed';
/** Event emitted by the audio engine on output device switches or loss. */
const AUDIO_DEVICE_CHANGED = 'audio://device-changed';
/** Main → stage window: project snapshot (S08). */
const STAGE_SNAPSHOT = 'stage://snapshot';
/** Stage → main window: please send a snapshot. */
const STAGE_REQUEST = 'stage://request';
/** Event emitted when recent projects change (S09). */
const RECENTS_CHANGED = 'recents://changed';
/** Event emitted when close/quit is blocked by unsaved changes (S09). */
const CLOSE_REQUESTED = 'app://close-requested';
/** Event emitted when OS/single-instance asks to open a `.lwh`/`.lwhz` file (S09). */
const OPEN_FILE = 'app://open-file';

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
  const analysis: GridAnalysis = {
    bpm: raw.bpm ?? 0,
    beatsPerBar: raw.beatsPerBar,
    // Normalized like `normalizeProject`: an invalid unit must not survive
    // as a cast in `gridFromAnalysis` (see `validation.ts` header).
    beatUnit: normalizeBeatUnit(raw.beatUnit),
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
    method: raw.method ?? 'dsp',
  };
  // Reject instead of handing the store an invalid grid to apply: the
  // analysis flow surfaces this as an error and keeps the current grid.
  const error = validateGrid({
    bpm: analysis.bpm,
    beatsPerBar: analysis.beatsPerBar,
    beatUnit: analysis.beatUnit as Grid['beatUnit'],
    firstDownbeatSec: analysis.firstDownbeatSec,
    source: 'analysis',
    locked: false,
    tempoSegments: analysis.tempoSegments,
  });
  if (error) {
    throw new Error(`invalid grid analysis: ${error}`);
  }
  return analysis;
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

function normalizeBeatUnit(unit: number): 2 | 4 | 8 {
  return unit === 2 || unit === 8 ? unit : 4;
}

function normalizeBarsPerLine(bars: number | null): 0.5 | 1 | 2 {
  if (bars === 0.5 || bars === 2) return bars;
  return 1;
}

function normalizeProject(raw: BindingsProject): Project {
  const ui = raw.ui
    ? {
        ...(raw.ui.showVocalSpace !== undefined ? { showVocalSpace: raw.ui.showVocalSpace } : {}),
        ...(raw.ui.followLyrics !== undefined ? { followLyrics: raw.ui.followLyrics } : {}),
        ...(raw.ui.findCaseSensitive !== undefined
          ? { findCaseSensitive: raw.ui.findCaseSensitive }
          : {}),
        ...(raw.ui.findWholeWord !== undefined ? { findWholeWord: raw.ui.findWholeWord } : {}),
        ...(raw.ui.loopRange
          ? {
              loopRange: {
                startSec: raw.ui.loopRange.startSec ?? 0,
                endSec: raw.ui.loopRange.endSec ?? 0,
                enabled: raw.ui.loopRange.enabled,
              },
            }
          : {}),
        ...(raw.ui.key
          ? {
              key: {
                root: raw.ui.key.root,
                mode: raw.ui.key.mode,
                confidence: raw.ui.key.confidence ?? 0,
              },
            }
          : {}),
      }
    : undefined;
  const normalizedGrid: Grid | null = raw.grid
    ? {
        bpm: raw.grid.bpm ?? 0,
        beatsPerBar: raw.grid.beatsPerBar,
        beatUnit: normalizeBeatUnit(raw.grid.beatUnit),
        firstDownbeatSec: raw.grid.firstDownbeatSec ?? 0,
        source: raw.grid.source,
        locked: raw.grid.locked,
        tempoSegments: (raw.grid.tempoSegments ?? []).map((s) => ({
          startBar: s.startBar,
          bpm: s.bpm ?? 0,
          startSec: s.startSec ?? 0,
        })),
      }
    : null;
  // The project arrived Rust-validated, so a failure here means the `?? 0`
  // defaults above manufactured an invalid grid (or the mirrors diverge).
  // Keep the project open without a grid instead of failing the open.
  const gridError = normalizedGrid ? validateGrid(normalizedGrid) : null;
  if (gridError) {
    void warn(`dropping invalid grid of project ${raw.id}: ${gridError}`).catch(() => undefined);
  }
  return {
    schemaVersion: 1,
    id: raw.id,
    meta: raw.meta,
    audio: {
      ...raw.audio,
      durationSec: raw.audio.durationSec ?? 0,
    },
    grid: gridError ? null : normalizedGrid,
    sections: raw.sections.map((s) => ({
      ...s,
      barsPerLine: normalizeBarsPerLine(s.barsPerLine),
      timing: s.timing.map((t) => ({ line: t.line, startSec: t.startSec ?? 0 })),
    })),
    notes: raw.notes,
    orphanedLyrics: raw.orphanedLyrics,
    takes: (raw.takes ?? []).map((take) => ({
      ...take,
      startSec: take.startSec ?? 0,
      durationSec: take.durationSec ?? 0,
      volume: take.volume ?? 1,
    })),
    ...(ui ? { ui } : {}),
  };
}

function normalizeRecordingStatus(raw: BindingsRecordingStatus): RecordingStatus {
  return {
    state: raw.state,
    levelPeak: raw.levelPeak ?? 0,
    levelRms: raw.levelRms ?? 0,
    elapsedSec: raw.elapsedSec ?? 0,
    autoStopped: raw.autoStopped,
  };
}

function normalizeRecordingResult(raw: BindingsRecordingResult): RecordingResult {
  return {
    fileName: raw.fileName,
    startSec: raw.startSec ?? 0,
    durationSec: raw.durationSec ?? 0,
    sampleRate: raw.sampleRate,
    channels: raw.channels,
    manualOffsetMs: raw.manualOffsetMs,
    compensationMs: raw.compensationMs,
    deviceName: raw.deviceName,
  };
}

function normalizeRecordingStartInfo(raw: BindingsRecordingStartInfo): RecordingStartInfo {
  return { startSec: raw.startSec ?? 0, deviceName: raw.deviceName };
}

/** Normalizes AI provider temperature fields (`number | null` → `number`, S12). */
/** Event: a check found a newer version (`update://available`, S15). */
const UPDATE_AVAILABLE = 'update://available';

function normalizeUpdateInfo(raw: UpdateInfo_Serialize): UpdateInfo {
  return { ...raw, date: raw.date ?? null };
}

function normalizeSettings(raw: Settings_Serialize): Settings {
  return {
    ...raw,
    aiProviders: raw.aiProviders.map(normalizeAiProvider),
  };
}

function normalizeProjectOpenResult(raw: BindingsProjectOpenResult): ProjectOpenResult {
  return {
    project: normalizeProject(raw.project),
    filePath: raw.filePath ?? null,
    audioStatus: raw.audioStatus,
    resolvedAudioPath: raw.resolvedAudioPath ?? null,
    actualAudioHash: raw.actualAudioHash ?? null,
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

  confirmQuit(): Promise<void> {
    return commands.appConfirmQuit();
  }

  onCloseRequested(listener: () => void): Promise<Unlisten> {
    return listen(CLOSE_REQUESTED, () => {
      listener();
    });
  }

  takePendingOpenFile(): Promise<string | null> {
    return commands.appTakePendingFile();
  }

  async updateCheck(): Promise<UpdateCheckResult> {
    const raw = await commands.updateCheck();
    return {
      status: raw.status,
      currentVersion: raw.currentVersion,
      update: raw.update ? normalizeUpdateInfo(raw.update) : null,
    };
  }

  async updateInstall(onProgress?: (progress: UpdateProgress) => void): Promise<void> {
    const channel = new Channel<UpdateProgress_Serialize>();
    if (onProgress) {
      channel.onmessage = (raw) => {
        onProgress(
          raw.phase === 'download'
            ? { phase: 'download', downloaded: raw.downloaded ?? 0, total: raw.total ?? null }
            : { phase: 'installing' },
        );
      };
    }
    await commands.updateInstall(channel);
  }

  async updateOpenDownload(): Promise<void> {
    await commands.updateOpenDownload();
  }

  async releasesChangelog(since: string): Promise<ReleaseNotes[]> {
    const raw = await commands.releasesChangelog(since);
    return raw.map((entry) => ({ ...entry, date: entry.date ?? null }));
  }

  onUpdateAvailable(listener: (info: UpdateInfo) => void): Promise<Unlisten> {
    return listen<UpdateInfo_Serialize>(UPDATE_AVAILABLE, (event) => {
      listener(normalizeUpdateInfo(event.payload));
    });
  }

  onOpenFile(listener: () => void): Promise<Unlisten> {
    return listen(OPEN_FILE, () => {
      listener();
    });
  }

  async getSettings(): Promise<Settings> {
    return normalizeSettings(await commands.settingsGet());
  }

  async updateSettings(patch: SettingsPatch): Promise<Settings> {
    return normalizeSettings(await commands.settingsUpdate(patch));
  }

  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten> {
    return listen<Settings_Serialize>(SETTINGS_CHANGED, (event) => {
      listener(normalizeSettings(event.payload));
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

  mlStatus(): Promise<MlStatus> {
    return commands.mlStatus();
  }

  async mlInstallModel(
    variant: MlModelVariant,
    onProgress?: (progress: MlDownloadProgress) => void,
  ): Promise<MlStatus> {
    const channel = new Channel<MlDownloadProgress>();
    if (onProgress) {
      channel.onmessage = onProgress;
    }
    return commands.mlModelInstall(variant, channel);
  }

  async mlCancelInstall(variant: MlModelVariant): Promise<void> {
    await commands.mlModelInstallCancel(variant);
  }

  async mlRemoveModel(variant: MlModelVariant): Promise<MlStatus> {
    return commands.mlModelRemove(variant);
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

  phoneticsWord(language: SongLanguage, word: string): Promise<WordPhonetics | null> {
    return commands.phoneticsWord(language, word);
  }

  async rhymesFind(
    language: SongLanguage,
    word: string,
    query: RhymeQuery,
  ): Promise<RhymeSuggestion[]> {
    const results = await commands.rhymesFind(language, word, query);
    return results.map((r) => ({
      word: r.word,
      kind: r.kind,
      score: r.score ?? 0,
      rankScore: r.rankScore ?? 0,
      syllables: r.syllables,
      matchedSyllables: r.matchedSyllables,
      frequencyRank: r.frequencyRank ?? null,
      capitalized: r.capitalized,
    }));
  }

  analyzeRhymes(language: SongLanguage, lines: string[]) {
    return commands.rhymesAnalyze(language, lines);
  }

  findSynonyms(language: SongLanguage, word: string): Promise<string[]> {
    return commands.synonymsFind(language, word);
  }

  userLexiconList(language: SongLanguage): Promise<UserLexiconEntry[]> {
    return commands.userLexiconList(language);
  }

  userLexiconSet(language: SongLanguage, entry: UserLexiconEntry): Promise<UserLexiconEntry[]> {
    return commands.userLexiconSet(language, entry);
  }

  userLexiconRemove(language: SongLanguage, word: string): Promise<UserLexiconEntry[]> {
    return commands.userLexiconRemove(language, word);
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

  setMenu(
    items: MenuItemSpec[],
    onAction: (id: CommandId) => void,
    onRecent?: (path: string) => void,
  ): Promise<void> {
    this.menu ??= new TauriMenu(platformFromUserAgent(globalThis.navigator.userAgent));
    return this.menu.set(items, onAction, onRecent);
  }

  async pickProjectFile(filterName: string): Promise<string | null> {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: filterName, extensions: ['lwh', 'lwhz'] }],
    });
    return typeof selected === 'string' ? selected : null;
  }

  async pickSaveProjectFile(filterName: string, defaultPath?: string): Promise<string | null> {
    const selected = await saveDialog({
      ...(defaultPath ? { defaultPath } : {}),
      filters: [{ name: filterName, extensions: ['lwh'] }],
    });
    return typeof selected === 'string' ? selected : null;
  }

  async pickSavePackageFile(filterName: string, defaultPath?: string): Promise<string | null> {
    const selected = await saveDialog({
      ...(defaultPath ? { defaultPath } : {}),
      filters: [{ name: filterName, extensions: ['lwhz'] }],
    });
    return typeof selected === 'string' ? selected : null;
  }

  async pickDirectory(title?: string): Promise<string | null> {
    const selected = await openDialog({
      multiple: false,
      directory: true,
      ...(title ? { title } : {}),
    });
    return typeof selected === 'string' ? selected : null;
  }

  async pickExportFile(
    filterName: string,
    extension: string,
    defaultPath?: string,
  ): Promise<string | null> {
    const selected = await saveDialog({
      ...(defaultPath ? { defaultPath } : {}),
      filters: [{ name: filterName, extensions: [extension] }],
    });
    return typeof selected === 'string' ? selected : null;
  }

  async saveProject(project: Project, path: string): Promise<Project> {
    return normalizeProject(await commands.projectSave(project, path));
  }

  async openProject(path: string): Promise<ProjectOpenResult> {
    return normalizeProjectOpenResult(await commands.projectOpen(path));
  }

  checkAudioHash(path: string, expectedHash: string): Promise<AudioHashCheck> {
    return commands.projectCheckAudioHash(path, expectedHash);
  }

  async setDirty(dirty: boolean): Promise<void> {
    await commands.projectSetDirty(dirty);
  }

  async exportPackage(project: Project, destPath: string, takesDir: string | null): Promise<void> {
    await commands.projectExportPackage(project, destPath, takesDir);
  }

  async openPackage(packagePath: string, extractDir: string): Promise<ProjectOpenResult> {
    return normalizeProjectOpenResult(await commands.projectOpenPackage(packagePath, extractDir));
  }

  listRecents(): Promise<RecentProjectEntry[]> {
    return commands.recentList();
  }

  clearRecents(): Promise<RecentProjectEntry[]> {
    return commands.recentClear();
  }

  removeRecent(path: string): Promise<RecentProjectEntry[]> {
    return commands.recentRemove(path);
  }

  onRecentsChanged(listener: (entries: RecentProjectEntry[]) => void): Promise<Unlisten> {
    return listen<RecentProjectEntry[]>(RECENTS_CHANGED, (event) => {
      listener(event.payload);
    });
  }

  async saveRecovery(project: Project, filePath: string | null): Promise<void> {
    await commands.recoverySave(project, filePath);
  }

  listRecoveries(): Promise<RecoveryEntry[]> {
    return commands.recoveryList();
  }

  async loadRecovery(id: string): Promise<ProjectOpenResult> {
    return normalizeProjectOpenResult(await commands.recoveryLoad(id));
  }

  async discardRecovery(id: string): Promise<void> {
    await commands.recoveryDiscard(id);
  }

  renderExportText(project: Project, options: ExportTextOptions): Promise<string> {
    return commands.exportRenderText(project, options);
  }

  async writeExportText(path: string, content: string): Promise<void> {
    await commands.exportWriteText(path, content);
  }

  async writeExportBinary(path: string, bytes: Uint8Array): Promise<void> {
    await commands.exportWriteBinary(path, Array.from(bytes));
  }

  audioExportPrepare() {
    return commands.audioExportPrepare();
  }

  async audioExportChunk(startFrame: number, frameCount: number): Promise<Float32Array> {
    const buffer = await invoke<ArrayBuffer>('audio_export_chunk', { startFrame, frameCount });
    return new Float32Array(buffer);
  }

  exportFileBegin(path: string): Promise<string> {
    return commands.exportFileBegin(path);
  }

  async exportFileAppend(token: string, bytes: Uint8Array): Promise<void> {
    await commands.exportFileAppend(token, Array.from(bytes));
  }

  async exportFileFinish(token: string): Promise<void> {
    await commands.exportFileFinish(token);
  }

  async exportFileAbort(token: string): Promise<void> {
    await commands.exportFileAbort(token);
  }

  aiSetKey(providerId: string, key: string | null): Promise<boolean> {
    return commands.aiSetKey(providerId, key);
  }

  aiProviderStatuses(): Promise<AiProviderStatus[]> {
    return commands.aiProviderStatuses();
  }

  aiListModels(providerId: string): Promise<string[]> {
    return commands.aiListModels(providerId);
  }

  aiTestConnection(providerId: string): Promise<AiTestResult> {
    return commands.aiTestConnection(providerId).then(normalizeAiTestResult);
  }

  async aiRun(request: AiRunRequest, onDelta?: (delta: string) => void): Promise<AiSuggestion[]> {
    const channel = new Channel<string>();
    if (onDelta) {
      channel.onmessage = onDelta;
    }
    const results = await commands.aiRun(request, channel);
    return results.map(normalizeAiSuggestion);
  }

  async aiCancel(requestId: string): Promise<void> {
    await commands.aiCancel(requestId);
  }

  getRecordingDevices(): Promise<InputDeviceInfo[]> {
    return commands.recordingDevices();
  }

  async setRecordingDevice(deviceId: string | null): Promise<void> {
    await commands.recordingSetDevice(deviceId);
  }

  async recordingMonitorStart(): Promise<void> {
    await commands.recordingMonitorStart();
  }

  async recordingMonitorStop(): Promise<void> {
    await commands.recordingMonitorStop();
  }

  async recordingStatus(): Promise<RecordingStatus> {
    return normalizeRecordingStatus(await commands.recordingStatus());
  }

  async recordingStart(mode: RecordingMode, countInBars: number): Promise<RecordingStartInfo> {
    return normalizeRecordingStartInfo(await commands.recordingStart(mode, countInBars));
  }

  async recordingStop(takesDir: string): Promise<RecordingResult> {
    return normalizeRecordingResult(await commands.recordingStop(takesDir));
  }

  async recordingCancel(): Promise<void> {
    await commands.recordingCancel();
  }

  takesDir(projectId: string, projectFilePath: string | null): Promise<string> {
    return commands.takesDir(projectId, projectFilePath);
  }

  async setTakesMix(takes: TakeMixInput[]): Promise<string[]> {
    return commands.takesSetMix(takes);
  }

  async getTakePeaks(path: string): Promise<number[]> {
    const raw = await commands.takePeaks(path);
    return raw.map((value) => value ?? 0);
  }

  async deleteTakeFile(path: string): Promise<void> {
    await commands.takeDeleteFile(path);
  }

  moveTakeFiles(
    fromDir: string,
    toDir: string,
    fileNames: string[],
    keepSource: boolean,
  ): Promise<string[]> {
    return commands.takesMoveFiles(fromDir, toDir, fileNames, keepSource);
  }

  log(level: LogLevel, message: string): void {
    void LOGGERS[level](message).catch(() => undefined);
  }
}
