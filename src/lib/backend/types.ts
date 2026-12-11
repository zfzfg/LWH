import type {
  Grid,
  NormalizedAudioImport,
  Project,
  ProjectAudio,
  SectionKind,
  SongLanguage,
  Take,
} from '@/lib/project/types';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import type {
  AiProviderConfig_Serialize,
  AiProviderKind,
  AiProviderStatus,
  AiRunRequest_Deserialize,
  AiSuggestion_Serialize,
  AiTestResult_Serialize,
  AnalysisMethod,
  AnalysisProgress,
  AppFolder,
  AppInfo,
  AudioDeviceInfo,
  AudioHashCheck,
  ExportTextOptions,
  MlDownloadProgress,
  MlModelVariant,
  MlStatus,
  ImportProgress,
  InputDeviceInfo,
  LinePhonetics,
  PanelLayout_Serialize,
  PlaybackState,
  ProjectAudioStatus,
  RecentProjectEntry,
  RecoveryEntry,
  RecordingMode,
  RecordingState,
  RhymeKind,
  RhymeQuery,
  SectionRhymeAnalysis_Serialize,
  Settings_Serialize,
  SettingsPatch_Deserialize,
  SystemAppearance_Serialize,
  UserLexiconEntry,
  VideoAudioInfo,
  WordPhonetics,
} from './bindings';

export type {
  AnalysisMethod,
  MlDownloadProgress,
  MlModelStatus,
  MlModelVariant,
  MlStatus,
  AiProviderKind,
  AiTask,
  AnalysisProgress,
  AnalysisStage,
  AppFolder,
  AppInfo,
  AppPathsInfo,
  AudioDeviceInfo,
  AudioHashCheck,
  BpmCandidate,
  CommandError,
  ExportTextFormat,
  ExportTextOptions,
  ImportProgress,
  ImportStage,
  InspectorTab,
  LinePhonetics,
  PeakLevelInfo,
  PeakPyramidInfo,
  Platform,
  PlaybackState,
  ProjectAudioStatus,
  PhoneticSource,
  PhoneticSyllable,
  InputDeviceInfo,
  RecentProjectEntry,
  RecoveryEntry,
  RecordingMode,
  RecordingState,
  RhymeGroupInfo,
  RhymeKind,
  RhymeMode,
  RhymeQuery,
  RhymeRole,
  RhymeSpan,
  LineRhymeInfo,
  VowelSpan,
  SettingsPane,
  SectionColor,
  VideoAudioInfo,
  VideoExportResolution,
  Stress,
  UiLanguageSetting,
  UserLexiconEntry,
  WordPhonetics,
} from './bindings';

/** Section rhyme analysis as the backend delivers it (Serialize variant, S11). */
export type SectionRhymeAnalysis = SectionRhymeAnalysis_Serialize;

export type { AiProviderStatus };

/** One configured AI provider (settings; the key itself never travels, S12). */
export interface AiProviderConfig {
  id: string;
  kind: AiProviderKind;
  name: string;
  baseUrl: string;
  model: string;
  temperature: number;
}

/** Normalizes a bindings provider config (specta `f64` becomes `number | null`). */
export function normalizeAiProvider(raw: AiProviderConfig_Serialize): AiProviderConfig {
  return {
    id: raw.id,
    kind: raw.kind,
    name: raw.name,
    baseUrl: raw.baseUrl,
    model: raw.model,
    temperature: raw.temperature ?? 0.7,
  };
}

/** One `aiRun` request as the frontend builds it (S12). */
export type AiRunRequest = AiRunRequest_Deserialize;

/** One generated suggestion after the local phonetic check (S12). */
export interface AiSuggestion {
  text: string;
  syllables: number;
  /** Target syllables of the request, if any. */
  targetSyllables: number | null;
  /** Accepted deviation from the target (S15: derived from the context). */
  syllableTolerance: number;
  /** Whether the syllables lie within target ± tolerance. */
  matchesSyllables: boolean;
  /** Word the rhyme check used (scheme partner, S15), if checked. */
  rhymeTarget: string | null;
  /** Rhyme kind against the rhyme target, if checked. */
  rhymeKind: RhymeKind | null;
  /** Rhyme strength 0…1 against the rhyme target, if checked. */
  rhymeScore: number | null;
}

function normalizeAiSuggestion(raw: AiSuggestion_Serialize): AiSuggestion {
  return {
    text: raw.text,
    syllables: raw.syllables,
    targetSyllables: raw.targetSyllables ?? null,
    syllableTolerance: raw.syllableTolerance,
    matchesSyllables: raw.matchesSyllables,
    rhymeTarget: raw.rhymeTarget ?? null,
    rhymeKind: raw.rhymeKind ?? null,
    rhymeScore: raw.rhymeScore ?? null,
  };
}

export { normalizeAiSuggestion };

/** Result of `aiTestConnection` after normalization (S14d). */
export interface AiTestResult {
  providerId: string;
  modelCount: number;
  /** Whether the provider exposed a model list at all. */
  modelListAvailable: boolean;
  /** Whether the configured model is in the list (`null` = unknown/not applicable). */
  configuredModelListed: boolean | null;
}

/** Normalizes a bindings test result (specta `Option<bool>` becomes `boolean | null`). */
export function normalizeAiTestResult(raw: AiTestResult_Serialize): AiTestResult {
  return {
    providerId: raw.providerId,
    modelCount: raw.modelCount,
    modelListAvailable: raw.modelListAvailable,
    configuredModelListed: raw.configuredModelListed ?? null,
  };
}

/** One rhyme suggestion of `rhymesFind` (non-null numbers, S10). */
export interface RhymeSuggestion {
  /** Candidate word (lowercase, as in the word list). */
  word: string;
  kind: RhymeKind;
  /** Rhyme strength 0…1. */
  score: number;
  /** Ranking value: score weighted by word frequency. */
  rankScore: number;
  /** Syllables of the candidate. */
  syllables: number;
  /** Trailing syllables whose vowels agree with the query. */
  matchedSyllables: number;
  /** Frequency rank (1 = most common) or `null`. */
  frequencyRank: number | null;
  /** German noun candidate: display capitalized (S11, B22). */
  capitalized: boolean;
}

/** One constant-tempo stretch of a variable-tempo grid (non-null floats, S06b). */
export interface TempoSegment {
  /** 0-based index of the first bar played at this tempo. */
  startBar: number;
  /** Grid-unit BPM inside this segment. */
  bpm: number;
  /** Downbeat time of `startBar` in seconds. */
  startSec: number;
}

/** Grid-analysis result with non-null floats after boundary normalization (S05). */
export interface GridAnalysis {
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  firstDownbeatSec: number;
  confidence: number;
  bpmCandidates: { bpm: number; score: number }[];
  tempoStability: number;
  /** Detected tempo segments; empty = constant tempo at `bpm` (S06b). */
  tempoSegments: TempoSegment[];
  /** Analyser that produced the grid (S14; `dsp` unless Beat This! ran). */
  method: AnalysisMethod;
}

/** One detected section (non-null floats after boundary normalization, S06). */
export interface DetectedSection {
  kind: SectionKind;
  startBar: number;
  barCount: number;
  confidence: number;
  clusterId: number | null;
}

/** Estimated musical key (S06). */
export interface KeyEstimate {
  /** Root pitch class (`0` = C … `11` = B). */
  root: number;
  mode: 'major' | 'minor';
  confidence: number;
}

/** Structure-analysis result with non-null floats after normalization (S06). */
export interface StructureAnalysis {
  sections: DetectedSection[];
  /** Vocal-space score per beat (`0..=1`, 1 = lots of room). */
  vocalSpace: number[];
  totalBars: number;
  key: KeyEstimate | null;
}

/** Metronome on/off and volume (`0..=1`) as the engine expects it. */
export interface MetronomeSettings {
  enabled: boolean;
  volume: number;
}

/** Settings as the backend delivers them (AI providers normalized, S12). */
export type Settings = Omit<Settings_Serialize, 'aiProviders'> & {
  aiProviders: AiProviderConfig[];
};
/** Partial settings update; omitted fields stay unchanged. */
export type SettingsPatch = SettingsPatch_Deserialize;

/** Per-type section adjustments (name, colour, bars per line; S15). */
export type SectionTypes = Settings['sectionTypes'];
/** Adjustments of one section type (S15). */
export type SectionTypeStyle = SectionTypes['intro'];
export type PanelLayout = PanelLayout_Serialize;
export type SystemAppearance = SystemAppearance_Serialize;

export type AudioImportResult = NormalizedAudioImport;
export type ImportedProjectAudio = ProjectAudio;

/** Loop region in seconds (non-null floats after boundary normalization). */
export interface LoopRange {
  startSec: number;
  endSec: number;
  enabled: boolean;
}

/** Playback status snapshot streamed by the audio engine (~30 Hz while playing). */
export interface PlaybackStatus {
  state: PlaybackState;
  positionSec: number;
  durationSec: number;
  loop: LoopRange;
  /**
   * Remaining count-in in seconds (S08): the engine clicks in while the
   * position waits at the target. Absent or `0` = no count-in running.
   */
  countInSec?: number;
}

/**
 * What the stage window shows (S08): the main window publishes the open
 * project (or `null`) whenever it changes and when the stage asks for it.
 */
export interface StageSnapshot {
  project: Project | null;
}

/** Recorder snapshot with non-null floats after normalization (S13). */
export interface RecordingStatus {
  state: RecordingState;
  levelPeak: number;
  levelRms: number;
  elapsedSec: number;
  autoStopped: boolean;
}

/** Result of `recordingStop` with non-null floats after normalization (S13). */
export interface RecordingResult {
  fileName: string;
  startSec: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  manualOffsetMs: number;
  compensationMs: number;
  deviceName: string;
}

/** Start confirmation with non-null numbers after normalization (S13). */
export interface RecordingStartInfo {
  startSec: number;
  deviceName: string;
}

/** One take handed to the mixer: metadata plus its resolved WAV path (S13). */
export interface TakeMixInput {
  take: Take;
  path: string;
}

/** Payload emitted when the active output device changes or is lost. */
export interface DeviceChangedPayload {
  deviceId: string | null;
  deviceName: string | null;
  /** `"userSelected" | "deviceLost" | "deviceRerouted" | "deviceRestored" | "streamError"`. */
  reason: string;
  paused: boolean;
}

/** Normalized result of opening a `.lwh` file, `.lwhz` package or recovery snapshot (S09). */
export interface ProjectOpenResult {
  project: Project;
  filePath: string | null;
  audioStatus: ProjectAudioStatus;
  resolvedAudioPath: string | null;
  actualAudioHash: string | null;
}

/** Platform-agnostic file drag-and-drop events delivered to the main window. */
export type FileDropEvent =
  | { type: 'enter'; paths: string[] }
  | { type: 'over' }
  | { type: 'drop'; paths: string[] }
  | { type: 'leave' };

/** Handle returned when subscribing to live playback status. */
export interface PlaybackSubscription {
  initial: PlaybackStatus;
  unlisten: Unlisten;
}

/** Which implementation serves the backend calls. */
export type BackendKind = 'tauri' | 'mock';

/** Which window this webview renders. */
export type WindowKind = 'main' | 'settings' | 'stage';

/** What an update check found (S15). */
export type UpdateStatus = 'available' | 'upToDate' | 'notConfigured';

/** A newer LWH version announced by the release manifest (S15). */
export interface UpdateInfo {
  version: string;
  currentVersion: string;
  /** Release notes (Markdown, rendered without raw HTML). */
  notes: string;
  /** Publication date (RFC 3339), if known. */
  date: string | null;
  /** Portable build: update by downloading the new ZIP. */
  portable: boolean;
}

/** Result of `updateCheck` (S15). */
export interface UpdateCheckResult {
  status: UpdateStatus;
  currentVersion: string;
  update: UpdateInfo | null;
}

/** Progress of `updateInstall` (S15). */
export type UpdateProgress =
  { phase: 'download'; downloaded: number; total: number | null } | { phase: 'installing' };

/** Release notes of one published version (S15). */
export interface ReleaseNotes {
  version: string;
  name: string;
  date: string | null;
  notes: string;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Removes a listener. */
export type Unlisten = () => void;

/**
 * The only door from the UI to the native side (plan D04). Features never import
 * `@tauri-apps/*` directly; they call this interface, so the whole UI also runs in a
 * plain browser against {@link MockBackend} (demo mode, component tests, screenshots).
 */
export interface Backend {
  readonly kind: BackendKind;
  /** The window this frontend instance belongs to. */
  readonly window: WindowKind;

  /** Version, platform, architecture, portable mode and paths of the running app. */
  appInfo(): Promise<AppInfo>;
  /** Accessibility preferences the webview cannot query itself (macOS). */
  systemAppearance(): Promise<SystemAppearance>;
  /** Opens an app folder (data, logs) in the file manager. */
  openFolder(folder: AppFolder): Promise<void>;
  /** Checks the release manifest for a newer version (S15). */
  updateCheck(): Promise<UpdateCheckResult>;
  /**
   * Downloads, verifies and installs the pending update, then restarts
   * (installed builds only; S15). Save unsaved work before calling.
   */
  updateInstall(onProgress?: (progress: UpdateProgress) => void): Promise<void>;
  /** Opens the download of the pending update (portable ZIP / release page, S15). */
  updateOpenDownload(): Promise<void>;
  /** Release notes of all published versions newer than `since` (S15). */
  releasesChangelog(since: string): Promise<ReleaseNotes[]>;
  /** Fires in every window when a check found a newer version (S15). */
  onUpdateAvailable(listener: (info: UpdateInfo) => void): Promise<Unlisten>;
  /** Quits the app (prompts for confirmation if unsaved changes exist). */
  quit(): Promise<void>;
  /** Quits unconditionally after the user confirmed unsaved changes. */
  confirmQuit(): Promise<void>;
  /** Fires when closing/quitting was intercepted due to unsaved changes. */
  onCloseRequested(listener: () => void): Promise<Unlisten>;
  /** Returns and clears any `.lwh`/`.lwhz` path passed at startup or from OS open. */
  takePendingOpenFile(): Promise<string | null>;
  /** Fires when the OS or a second instance wants to open a project file. */
  onOpenFile(listener: () => void): Promise<Unlisten>;

  getSettings(): Promise<Settings>;
  /** Applies a partial update; all windows receive the result via `onSettingsChanged`. */
  updateSettings(patch: SettingsPatch): Promise<Settings>;
  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten>;
  /** Opens (or focuses) the settings window. */
  openSettingsWindow(): Promise<void>;
  /** Opens (or focuses) the stage window (karaoke, always dark, S08). */
  openStageWindow(): Promise<void>;
  /** Main window → stage window: the project to show. */
  publishStageSnapshot(snapshot: StageSnapshot): Promise<void>;
  /** Stage window: receives project snapshots from the main window. */
  onStageSnapshot(listener: (snapshot: StageSnapshot) => void): Promise<Unlisten>;
  /** Stage window → main window: asks for a fresh snapshot (on start). */
  requestStageSnapshot(): Promise<void>;
  /** Main window: the stage window asks for a snapshot. */
  onStageSnapshotRequest(listener: () => void): Promise<Unlisten>;

  /** Opens a native file dialog filtered to supported audio formats (`null` if cancelled). */
  pickAudioFile(filterName: string): Promise<string | null>;
  /** Imports and decodes an audio file, streaming stage progress until resolved or cancelled. */
  importAudio(
    path: string,
    onProgress?: (progress: ImportProgress) => void,
  ): Promise<AudioImportResult>;
  /** Cancels any currently running audio import. */
  cancelAudioImport(): Promise<void>;
  /** Fetches packed `i16` `[min, max, rms]` triples for a level of the active peak pyramid. */
  getAudioPeaks(level: number): Promise<Int16Array>;
  /** Lists available audio output devices. */
  getAudioDevices(): Promise<AudioDeviceInfo[]>;
  /** Selects the active output device (`null` = system default) and persists it in settings. */
  setAudioDevice(deviceId: string | null): Promise<void>;
  /** Listens to audio output device changes or disconnects. */
  onAudioDeviceChanged(listener: (payload: DeviceChangedPayload) => void): Promise<Unlisten>;

  /** Starts or resumes playback of the currently loaded audio. */
  playbackPlay(): Promise<void>;
  /**
   * Counts in `bars` bars (clicks at the tempo at the playhead), then starts
   * playback exactly at the playhead (S08). Without a grid: plain play.
   */
  playbackPlayCountIn(bars: number): Promise<void>;
  /** Pauses playback with a click-free fade-out. */
  playbackPause(): Promise<void>;
  /** Seeks to `positionSec` seconds. */
  playbackSeek(positionSec: number): Promise<void>;
  /** Updates the loop range and active flag. */
  playbackSetLoop(loopRange: LoopRange): Promise<void>;
  /** Sets relative playback volume (`0.0..=1.0`). */
  playbackSetVolume(volume: number): Promise<void>;
  /** Subscribes to live playback status snapshots (~30 Hz while playing). */
  subscribePlayback(listener: (status: PlaybackStatus) => void): Promise<PlaybackSubscription>;

  /** Analyses tempo/beat/meter of the imported audio, streaming stage progress. */
  analyzeGrid(onProgress?: (progress: AnalysisProgress) => void): Promise<GridAnalysis>;
  /** Analyses song structure (sections, vocal space, key) under `grid` (S06). */
  analyzeStructure(
    grid: Grid,
    onProgress?: (progress: AnalysisProgress) => void,
  ): Promise<StructureAnalysis>;
  /** Cancels any currently running grid analysis. */
  cancelAnalysis(): Promise<void>;
  /** Precise (ML) analysis: build support and model install state (S14). */
  mlStatus(): Promise<MlStatus>;
  /**
   * Downloads and verifies a Beat This! model (explicit user action only),
   * streaming determinate progress; resolves with the new status (S14).
   */
  mlInstallModel(
    variant: MlModelVariant,
    onProgress?: (progress: MlDownloadProgress) => void,
  ): Promise<MlStatus>;
  /** Cancels a running model download (S14). */
  mlCancelInstall(variant: MlModelVariant): Promise<void>;
  /** Deletes an installed model; resolves with the new status (S14). */
  mlRemoveModel(variant: MlModelVariant): Promise<MlStatus>;
  /** Sets (or clears) the musical grid the engine metronome follows. */
  engineSetGrid(grid: Grid | null): Promise<void>;
  /** Enables/disables the metronome and sets its volume (`0..=1`). */
  engineSetMetronome(settings: MetronomeSettings): Promise<void>;

  /**
   * Syllable counts per line and word (S07 heuristic, S10 lexicon engine –
   * same signature; words carry an `adlib` flag). Lines are analysed in order.
   */
  analyzeLines(language: SongLanguage, lines: string[]): Promise<LinePhonetics[]>;
  /** Phonetic details of one word (IPA, syllables, hyphenation, rhyme key; S10). */
  phoneticsWord(language: SongLanguage, word: string): Promise<WordPhonetics | null>;
  /** Rhyme suggestions for a word, best first (S10). */
  rhymesFind(language: SongLanguage, word: string, query: RhymeQuery): Promise<RhymeSuggestion[]>;
  /** Rhyme analysis of one section's lines (S11). */
  analyzeRhymes(language: SongLanguage, lines: string[]): Promise<SectionRhymeAnalysis>;
  /** Synonyms of a word (WordNet EN / OpenThesaurus DE, S11). */
  findSynonyms(language: SongLanguage, word: string): Promise<string[]>;
  /** User pronunciation dictionary of a song language, sorted by word (S10). */
  userLexiconList(language: SongLanguage): Promise<UserLexiconEntry[]>;
  /** Adds or replaces a user dictionary entry; returns the new list. */
  userLexiconSet(language: SongLanguage, entry: UserLexiconEntry): Promise<UserLexiconEntry[]>;
  /** Removes a user dictionary entry (case-insensitive); returns the new list. */
  userLexiconRemove(language: SongLanguage, word: string): Promise<UserLexiconEntry[]>;

  /** Subscribes to file drag-and-drop lifecycle events over the window. */
  onFileDrop(listener: (event: FileDropEvent) => void): Promise<Unlisten>;

  /** Shows the current window (windows start hidden until the first paint). */
  showWindow(): Promise<void>;
  closeWindow(): Promise<void>;
  setWindowTitle(title: string): Promise<void>;
  toggleFullscreen(): Promise<void>;
  /** Whether the current window is in (system) full screen. */
  isFullscreen(): Promise<boolean>;
  minimizeWindow(): Promise<void>;
  toggleMaximizeWindow(): Promise<void>;

  /**
   * Installs or updates the native menu of the main window. Repeated calls with
   * the same structure only patch changed labels and enabled states.
   */
  setMenu(
    items: MenuItemSpec[],
    onAction: (id: CommandId) => void,
    onRecent?: (path: string) => void,
  ): Promise<void>;

  /** Project files, packages, recents, recovery and export (S09). */
  pickProjectFile(filterName: string): Promise<string | null>;
  pickSaveProjectFile(filterName: string, defaultPath?: string): Promise<string | null>;
  pickSavePackageFile(filterName: string, defaultPath?: string): Promise<string | null>;
  pickDirectory(title?: string): Promise<string | null>;
  pickExportFile(
    filterName: string,
    extension: string,
    defaultPath?: string,
  ): Promise<string | null>;
  saveProject(project: Project, path: string): Promise<Project>;
  openProject(path: string): Promise<ProjectOpenResult>;
  checkAudioHash(path: string, expectedHash: string): Promise<AudioHashCheck>;
  setDirty(dirty: boolean): Promise<void>;
  exportPackage(project: Project, destPath: string, takesDir: string | null): Promise<void>;
  openPackage(packagePath: string, extractDir: string): Promise<ProjectOpenResult>;
  listRecents(): Promise<RecentProjectEntry[]>;
  clearRecents(): Promise<RecentProjectEntry[]>;
  /** Removes one entry (by path) from the recents list; returns the new list. */
  removeRecent(path: string): Promise<RecentProjectEntry[]>;
  onRecentsChanged(listener: (entries: RecentProjectEntry[]) => void): Promise<Unlisten>;
  saveRecovery(project: Project, filePath: string | null): Promise<void>;
  listRecoveries(): Promise<RecoveryEntry[]>;
  loadRecovery(id: string): Promise<ProjectOpenResult>;
  discardRecovery(id: string): Promise<void>;
  renderExportText(project: Project, options: ExportTextOptions): Promise<string>;
  writeExportText(path: string, content: string): Promise<void>;
  writeExportBinary(path: string, bytes: Uint8Array): Promise<void>;

  /** Karaoke video export: prepares the beat as stereo 48 kHz PCM (cached per beat). */
  audioExportPrepare(): Promise<VideoAudioInfo>;
  /** Interleaved stereo `f32` frames of the prepared export audio. */
  audioExportChunk(startFrame: number, frameCount: number): Promise<Float32Array>;
  /** Starts a chunked file export (temp sibling, renamed on finish); returns its token. */
  exportFileBegin(path: string): Promise<string>;
  /** Appends one chunk to a chunked export. */
  exportFileAppend(token: string, bytes: Uint8Array): Promise<void>;
  /** Finishes a chunked export, replacing the destination file. */
  exportFileFinish(token: string): Promise<void>;
  /** Aborts a chunked export and removes its temp file. */
  exportFileAbort(token: string): Promise<void>;

  /** Stores (or with `null`/empty removes) a provider API key; returns whether one is set (S12). */
  aiSetKey(providerId: string, key: string | null): Promise<boolean>;
  /** Key presence per configured provider – never the key material (S12). */
  aiProviderStatuses(): Promise<AiProviderStatus[]>;
  /** Fetches the provider's current model ids (S12). */
  aiListModels(providerId: string): Promise<string[]>;
  /** Checks a provider by listing its models (S12). */
  aiTestConnection(providerId: string): Promise<AiTestResult>;
  /**
   * Runs one AI task, streaming reply text deltas; resolves with the locally
   * checked suggestions (S12). Only ever triggered by an explicit user action.
   */
  aiRun(request: AiRunRequest, onDelta?: (delta: string) => void): Promise<AiSuggestion[]>;
  /** Cancels the run under `requestId`, if any (S12). */
  aiCancel(requestId: string): Promise<void>;

  /** Scratch-take recording and takes files (S13). */
  getRecordingDevices(): Promise<InputDeviceInfo[]>;
  /** Selects the active input device (`null` = system default) and persists it. */
  setRecordingDevice(deviceId: string | null): Promise<void>;
  /** Opens the input stream for level metering (no capture). */
  recordingMonitorStart(): Promise<void>;
  /** Closes the input stream (level metering stops). */
  recordingMonitorStop(): Promise<void>;
  /** Current recorder snapshot (state, levels, elapsed, auto-stop flag). */
  recordingStatus(): Promise<RecordingStatus>;
  /** Starts a take from the playhead or punched into the loop. */
  recordingStart(mode: RecordingMode, countInBars: number): Promise<RecordingStartInfo>;
  /** Stops the take and writes its WAV into `takesDir`. */
  recordingStop(takesDir: string): Promise<RecordingResult>;
  /** Discards the running take and pauses playback. */
  recordingCancel(): Promise<void>;
  /** Takes folder for a project: beside the `.lwh` file, else app-data. */
  takesDir(projectId: string, projectFilePath: string | null): Promise<string>;
  /** Replaces the engine take layers; returns ids of unavailable takes. */
  setTakesMix(takes: TakeMixInput[]): Promise<string[]>;
  /** Peak envelope (`0..=1`) of a take WAV for its timeline lane. */
  getTakePeaks(path: string): Promise<number[]>;
  /** Deletes one take WAV file (idempotent when already gone). */
  deleteTakeFile(path: string): Promise<void>;
  /**
   * Moves take WAVs between folders (copies them with `keepSource`, e.g. for
   * Save As); returns names that failed.
   */
  moveTakeFiles(
    fromDir: string,
    toDir: string,
    fileNames: string[],
    keepSource: boolean,
  ): Promise<string[]>;

  /** Writes to the app log (native log file in the desktop app, console in the browser). */
  log(level: LogLevel, message: string): void;
}
