import { fileNameFromPath } from '@/lib/audio/formats';
import { MockPlaybackClock } from '@/lib/demo/mock-playback-clock';
import type { CommandErrorLike } from '@/lib/errors';
import { platformFromUserAgent } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';
import { DEFAULT_SETTINGS, applySettingsPatch } from './defaults';

// Re-exported for existing importers; the implementation lives in
// `./defaults` so production code need not pull in this mock (S14b/B18).
export { applySettingsPatch };
import { renderMockTextExport } from '@/lib/export/text-export';
import { beatTimeSec, countInSeconds } from '@/lib/grid/grid-math';
import { barStartSec, type Grid, type Project, type SongLanguage } from '@/lib/project/types';
import { validateGrid } from '@/lib/project/validation';
import { analyzeLineHeuristic } from '@/lib/phonetics/heuristic-syllables';
import {
  demoPhoneticsWord,
  demoRhymeAnalysis,
  demoRhymes,
  demoSynonyms,
} from '@/lib/phonetics/demo-phonetics';
import type { LinePhonetics, RhymeQuery, UserLexiconEntry, WordPhonetics } from './bindings';
import type {
  AiProviderConfig,
  AiProviderStatus,
  AiRunRequest,
  AiSuggestion,
  AiTestResult,
  AnalysisProgress,
  AppFolder,
  AppInfo,
  AudioDeviceInfo,
  AudioHashCheck,
  AudioImportResult,
  Backend,
  DeviceChangedPayload,
  ExportTextOptions,
  FileDropEvent,
  GridAnalysis,
  AnalysisMethod,
  MlDownloadProgress,
  MlModelVariant,
  MlStatus,
  ImportProgress,
  InputDeviceInfo,
  LogLevel,
  LoopRange,
  MetronomeSettings,
  PeakLevelInfo,
  Platform,
  PlaybackStatus,
  PlaybackSubscription,
  ProjectAudioStatus,
  ProjectOpenResult,
  RecentProjectEntry,
  RecoveryEntry,
  RecordingMode,
  RecordingResult,
  RecordingStartInfo,
  RecordingStatus,
  RhymeSuggestion,
  Settings,
  StructureAnalysis,
  SettingsPatch,
  StageSnapshot,
  SystemAppearance,
  TakeMixInput,
  Unlisten,
  UpdateCheckResult,
  UpdateInfo,
  UpdateProgress,
  ReleaseNotes,
  WindowKind,
} from './types';

const STORAGE_KEY = 'lwh.demo.settings';
const RECENTS_STORAGE_KEY = 'lwh.demo.recents';
const RECOVERY_STORAGE_KEY = 'lwh.demo.recovery';
const ML_STORAGE_KEY = 'lwh.demo.mlModels';
const CHANNEL_NAME = 'lwh.demo.settings';
/** Main tab ↔ stage tab of the browser demo (S08), like Tauri events. */
const STAGE_CHANNEL_NAME = 'lwh.demo.stage';

type StageMessage =
  | { type: 'snapshot'; snapshot: StageSnapshot }
  | { type: 'request' }
  | { type: 'status'; status: PlaybackStatus }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; positionSec: number }
  | { type: 'countIn'; bars: number };
const MOCK_SAMPLE_RATE = 44100;
const BASE_FRAMES_PER_BUCKET = 128;
const MAX_TOP_LEVEL_BUCKETS = 2048;

export interface MockBackendOptions {
  info?: Partial<AppInfo>;
  settings?: Partial<Settings>;
  window?: WindowKind;
  /** Keep settings in `localStorage` and sync them across tabs (browser demo). */
  persist?: boolean;
  /** Path returned when `pickAudioFile` is invoked in tests (`null` cancels). */
  pickedAudioFile?: string | null;
  /** Custom import simulator (for testing progress, errors, tags, cancellation). */
  onImportAudio?: (
    path: string,
    onProgress?: (progress: ImportProgress) => void,
    signal?: { cancelled: boolean },
  ) => Promise<AudioImportResult>;
  /** Initial simulated output devices. */
  audioDevices?: AudioDeviceInfo[];
  /** Fixed result returned by `analyzeGrid` instead of the demo analysis. */
  gridAnalysis?: GridAnalysis;
  /** Custom grid-analysis simulator (tests: progress, cancellation, errors). */
  onAnalyzeGrid?: (
    onProgress?: (progress: AnalysisProgress) => void,
    signal?: { cancelled: boolean },
  ) => Promise<GridAnalysis>;
  /** Fixed result returned by `analyzeStructure` instead of the demo analysis. */
  structureAnalysis?: StructureAnalysis;
  /** Custom structure-analysis simulator (tests: progress, errors). */
  onAnalyzeStructure?: (
    grid: Grid,
    onProgress?: (progress: AnalysisProgress) => void,
    signal?: { cancelled: boolean },
  ) => Promise<StructureAnalysis>;
  /** Preset demo API keys by provider id (never shown back to the UI, S12). */
  aiKeys?: Record<string, string>;
  /** Custom AI-run simulator (tests: streaming, errors, cancellation). */
  onAiRun?: (
    request: AiRunRequest,
    onDelta?: (delta: string) => void,
    signal?: { cancelled: boolean },
  ) => Promise<AiSuggestion[]>;
  /** Simulated input devices (S13). */
  recordingDevices?: InputDeviceInfo[];
  /** Simulated update check result (S15; default: up to date). */
  update?: 'available' | 'none' | 'error' | 'notConfigured';
  /** Delay per simulated update download step in ms (S15). */
  updateStepMs?: number;
  /** Simulate a blocked microphone: monitor/record calls reject (S13 tests). */
  failRecording?: boolean;
  /** Build with the `ml` feature (default `true`; `false` = disabled UI, S14). */
  mlSupported?: boolean;
  /** Preinstalled model variants (S14). */
  mlInstalled?: MlModelVariant[];
  /** Delay between simulated download progress steps in ms (default 120). */
  mlDownloadStepMs?: number;
  /** Simulated download failure code (e.g. `mlChecksumMismatch`, S14 tests). */
  mlDownloadError?: string;
  /** Initial recent-project entries (worst-case demo, S14e). */
  recents?: RecentProjectEntry[];
  /** Delay between simulated import stages in ms (default 0; review screenshots, S14e). */
  importStepMs?: number;
  /** Extra simulated take WAV paths that "exist on disk" (worst-case demo, S16/B37). */
  takeFiles?: string[];
}

/** Sanitizes a project id to one path segment (mirrors Rust `AppPaths`). */
function sanitizeTakeSegment(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, '-')
    .slice(0, 80)
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return cleaned.length > 0 ? cleaned : 'project';
}

/** Takes folder mirror of the Rust resolution (S13): beside the `.lwh` file
 * (`song.lwh` → `song.takes`), else `(demo)/user/takes/<id>`. */
export function mockTakesDir(projectId: string, projectFilePath: string | null): string {
  if (projectFilePath) {
    const slash = projectFilePath.lastIndexOf('/');
    const base = slash >= 0 ? projectFilePath.slice(slash + 1) : projectFilePath;
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    if (stem.length > 0) {
      const dir = slash >= 0 ? projectFilePath.slice(0, slash + 1) : '';
      return `${dir}${stem}.takes`;
    }
  }
  return `(demo)/user/takes/${sanitizeTakeSegment(projectId)}`;
}

/** Deterministic pseudo-random envelope for a take path (demo peaks, S13). */
function mockTakeEnvelope(path: string): number[] {
  let hash = 2166136261;
  for (let i = 0; i < path.length; i++) {
    hash = Math.imul(hash ^ path.charCodeAt(i), 16777619);
  }
  let seed = hash >>> 0;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 256 }, (_, i) => {
    const speech = 0.25 + 0.45 * Math.abs(Math.sin(i * 0.09 + (seed % 7))) * (0.5 + 0.5 * next());
    return Math.min(1, speech);
  });
}

/** Demo provider of the browser demo (S12): local-compatible, key preset. */
export const DEMO_AI_PROVIDER: AiProviderConfig = {
  id: 'demo-local',
  kind: 'openaiCompatible',
  name: 'Demo (lokal)',
  baseUrl: 'http://localhost:11434/v1',
  model: 'demo-model',
  temperature: 0.7,
};

/** Demo analysis returned by the mock when no custom result is configured. */
export const MOCK_GRID_ANALYSIS: GridAnalysis = {
  bpm: 92,
  beatsPerBar: 4,
  beatUnit: 4,
  firstDownbeatSec: 0.52,
  confidence: 0.92,
  bpmCandidates: [
    { bpm: 92, score: 0.92 },
    { bpm: 184, score: 0.61 },
    { bpm: 46, score: 0.55 },
  ],
  tempoStability: 0.99,
  tempoSegments: [],
  method: 'dsp',
};

/** Download sizes of the Beat This! variants (mirrors the Rust catalogue, S14). */
export const MOCK_ML_MODEL_BYTES: Record<MlModelVariant, number> = {
  small0: 10_557_237,
  final0: 83_164_295,
};

/**
 * Demo structure analysis for a grid/duration (plan S06): the familiar
 * intro/verse/hook shape of the demo project, scaled to the total bars, with
 * a deterministic vocal-space curve and an A-minor key estimate.
 */
export function createMockStructureAnalysis(grid: Grid, durationSec: number): StructureAnalysis {
  // Piecewise counts via the tempo map (S06b): count bar/beat starts that
  // fall before the duration instead of assuming one constant tempo.
  let totalBars = 1;
  while (barStartSec(grid, totalBars) < durationSec && totalBars < 100_000) totalBars += 1;
  let beatCount = 1;
  while (beatTimeSec(grid, beatCount) < durationSec && beatCount < 1_000_000) beatCount += 1;
  const shape: [StructureAnalysis['sections'][number]['kind'], number, number | null][] = [
    ['intro', 4, null],
    ['verse', 16, 0],
    ['hook', 8, 1],
    ['verse', 16, 0],
    ['hook', 8, 1],
    ['bridge', 8, null],
    ['hook', 8, 1],
    ['outro', 4, null],
  ];
  const sections: StructureAnalysis['sections'] = [];
  let startBar = 0;
  for (const [kind, bars, clusterId] of shape) {
    if (startBar >= totalBars) break;
    const barCount = Math.min(bars, totalBars - startBar);
    sections.push({ kind, startBar, barCount, confidence: 0.82, clusterId });
    startBar += barCount;
  }
  if (sections.length === 0) {
    sections.push({
      kind: 'verse',
      startBar: 0,
      barCount: totalBars,
      confidence: 0.5,
      clusterId: null,
    });
  } else if (startBar < totalBars) {
    const last = sections[sections.length - 1];
    if (last) last.barCount += totalBars - startBar;
  }
  const vocalSpace = Array.from({ length: beatCount }, (_, i) => {
    const t = i / Math.max(1, beatCount - 1);
    const section = sections.find(
      (s) => i / grid.beatsPerBar >= s.startBar && i / grid.beatsPerBar < s.startBar + s.barCount,
    );
    const base =
      section?.kind === 'hook'
        ? 0.38
        : section?.kind === 'intro' || section?.kind === 'outro'
          ? 0.72
          : 0.58;
    return Math.min(0.95, Math.max(0.12, base + 0.16 * Math.sin(t * Math.PI * 9.3 + i * 0.11)));
  });
  return {
    sections,
    vocalSpace,
    totalBars,
    key: { root: 9, mode: 'minor', confidence: 0.81 },
  };
}

function loadStored(): Partial<Settings> {
  try {
    const text = globalThis.localStorage.getItem(STORAGE_KEY);
    return text ? (JSON.parse(text) as Partial<Settings>) : {};
  } catch {
    return {};
  }
}

/** Demo release notes for the update banner and changelog (S15, own text). */
const DEMO_RELEASE_NOTES = [
  '### Neu',
  '',
  '- **Sektionstypen** lassen sich in den Einstellungen umbenennen und einfärben.',
  '- Die KI achtet auf Takte, Silben, Reimschema und Bilder der Zeilen davor.',
  '',
  '### Behoben',
  '',
  '- Lange Projektnamen werden in der Titelleiste mit `…` gekürzt.',
].join('\n');

function bumpVersion(version: string, part: 'minor' | 'patch'): string {
  const [major = 0, minor = 0, patch = 0] = version
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  return part === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

function nextMinorVersion(version: string): string {
  return bumpVersion(version, 'minor');
}

function nextPatchVersion(version: string): string {
  return bumpVersion(version, 'patch');
}

class MockCommandError extends Error implements CommandErrorLike {
  readonly code: string;
  readonly details?: string;

  constructor(code: string, message: string, details?: string) {
    super(message);
    this.name = 'MockCommandError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

function commandError(code: string, message: string, details?: string): MockCommandError {
  return new MockCommandError(code, message, details);
}

/** First `validateGrid` error for a project grid, or `null` (see `validation.ts`). */
function projectGridError(project: Project): string | null {
  return project.grid ? validateGrid(project.grid) : null;
}

/** Assert-style guard for test/demo fixtures: an invalid grid throws loudly. */
function assertValidProjectGrid(project: Project, where: string): void {
  const error = projectGridError(project);
  if (error) throw new Error(`${where}: ${error}`);
}

/** Rejects a detected grid the normalizers would never hand to the store. */
function assertValidGridAnalysis(result: GridAnalysis): void {
  const error = validateGrid({
    bpm: result.bpm,
    beatsPerBar: result.beatsPerBar,
    beatUnit: result.beatUnit as Grid['beatUnit'],
    firstDownbeatSec: result.firstDownbeatSec,
    source: 'analysis',
    locked: false,
    tempoSegments: result.tempoSegments,
  });
  if (error) {
    throw commandError('invalidArgument', `invalid grid analysis: ${error}`);
  }
}

function buildMockPeakPyramid(
  durationSec: number,
  seedOffset = 0,
): { levelsMeta: PeakLevelInfo[]; levelData: Int16Array[]; totalFrames: number } {
  const totalFrames = Math.max(128, Math.round(durationSec * MOCK_SAMPLE_RATE));
  const finestBuckets = Math.max(1, Math.ceil(totalFrames / BASE_FRAMES_PER_BUCKET));
  const baseData = new Int16Array(finestBuckets * 3);
  for (let i = 0; i < finestBuckets; i++) {
    const t = i / Math.max(1, finestBuckets - 1);
    const introOutro = Math.min(1, t * 14, (1 - t) * 14);
    const sectionWave = 0.55 + 0.35 * Math.sin(t * Math.PI * 10 + seedOffset);
    const beatHit = ((Math.sin(i * 1.37) + 1) * 0.5) ** 1.5;
    const amp = Math.min(0.98, 0.08 + introOutro * sectionWave * (0.35 + 0.65 * beatHit));
    const rms = amp * (0.52 + 0.14 * Math.sin(i * 0.43));
    const maxI16 = Math.round(amp * 32767);
    const minI16 = -Math.round(amp * (0.9 + 0.1 * Math.cos(i * 2.1)) * 32767);
    const rmsI16 = Math.round(rms * 32767);
    baseData[i * 3] = minI16;
    baseData[i * 3 + 1] = maxI16;
    baseData[i * 3 + 2] = rmsI16;
  }

  const levelsMeta: PeakLevelInfo[] = [];
  const levelData: Int16Array[] = [];
  let currentData = baseData;
  let framesPerBucket = BASE_FRAMES_PER_BUCKET;
  let level = 0;

  let hasMoreLevels = true;
  while (hasMoreLevels) {
    const bucketCount = Math.floor(currentData.length / 3);
    levelsMeta.push({ level, framesPerBucket, bucketCount });
    levelData.push(currentData);
    if (bucketCount <= MAX_TOP_LEVEL_BUCKETS) {
      hasMoreLevels = false;
      continue;
    }
    const nextCount = Math.ceil(bucketCount / 2);
    const next = new Int16Array(nextCount * 3);
    for (let i = 0; i < nextCount; i++) {
      const a = i * 2;
      const b = Math.min(bucketCount - 1, a + 1);
      const minVal = Math.min(currentData[a * 3] ?? 0, currentData[b * 3] ?? 0);
      const maxVal = Math.max(currentData[a * 3 + 1] ?? 0, currentData[b * 3 + 1] ?? 0);
      const rmsA = currentData[a * 3 + 2] ?? 0;
      const rmsB = currentData[b * 3 + 2] ?? 0;
      const rmsVal = Math.round(Math.hypot(rmsA, rmsB) / Math.SQRT2);
      next[i * 3] = minVal;
      next[i * 3 + 1] = maxVal;
      next[i * 3 + 2] = Math.min(32767, rmsVal);
    }
    currentData = next;
    framesPerBucket *= 2;
    level++;
  }

  return { levelsMeta, levelData, totalFrames };
}

/** Own demo lines for the mock AI (no copyrighted text, plan S12). */
const DEMO_AI_LINES: Record<SongLanguage, string[]> = {
  de: [
    'und die Stadt schläft unter Neonlicht',
    'ich trag den Takt noch in der Brust',
    'zwischen Worten wächst ein neuer Anfang',
    'kein Kompass zeigt mir diese Richtung',
    'doch jeder Schritt klingt wie ein Chor',
  ],
  en: [
    'and the city sleeps beneath the neon sign',
    'I carry the beat inside my chest',
    'between the words a new start grows',
    'no compass points me down this road',
    'still every step sounds like a choir',
  ],
};

/** Deterministic mock suggestions per task (S12 demo/tests). */
function demoAiSuggestions(request: AiRunRequest): string[] {
  const count = Math.min(10, Math.max(1, request.count ?? 5));
  const language = request.language ?? 'de';
  if (request.task === 'rhymesInContext') {
    return (request.rhymeCandidates ?? []).slice(0, count);
  }
  const pool = DEMO_AI_LINES[language];
  const offset = (request.contextLines?.length ?? 0) % pool.length;
  const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];
  if (request.task === 'completeLine') {
    return rotated.slice(0, count).map((line) => ` ${line.split(' ').slice(2).join(' ')}`);
  }
  if (request.task === 'rewriteLine') {
    return rotated.filter((line) => line !== (request.currentLine ?? '')).slice(0, count);
  }
  return rotated.slice(0, count);
}

/**
 * In-browser stand-in for the native side: deterministic demo data, no I/O.
 * Used by `pnpm dev` in a normal browser and by component tests. The settings
 * window opens as a second tab (`#/settings`); both tabs stay in sync through a
 * `BroadcastChannel`, like the windows of the desktop app through Rust events.
 */
export class MockBackend implements Backend {
  readonly kind = 'mock' as const;
  readonly window: WindowKind;
  private readonly info: AppInfo;
  private settings: Settings;
  private readonly listeners = new Set<(settings: Settings) => void>();
  private readonly deviceListeners = new Set<(payload: DeviceChangedPayload) => void>();
  private readonly playbackListeners = new Set<(status: PlaybackStatus) => void>();
  private readonly channel: BroadcastChannel | null;
  private readonly stageChannel: BroadcastChannel | null;
  private readonly stageListeners = new Set<(snapshot: StageSnapshot) => void>();
  private readonly stageRequestListeners = new Set<() => void>();
  private readonly userLexicon: Record<SongLanguage, Map<string, UserLexiconEntry>> = {
    de: new Map(),
    en: new Map(),
  };
  private readonly persist: boolean;
  private pickedAudioFile: string | null;
  private readonly customImport?: MockBackendOptions['onImportAudio'];
  private activeImportSignal: { cancelled: boolean } | null = null;
  private devices: AudioDeviceInfo[];
  private peakLevels: Int16Array[] = [];
  private clock: MockPlaybackClock | null = null;
  private loopRange: LoopRange = { startSec: 0, endSec: 0, enabled: false };
  private statusTimer: ReturnType<typeof setInterval> | null = null;
  private volume = 1;
  private readonly presetGridAnalysis?: GridAnalysis;
  private readonly customAnalyze?: MockBackendOptions['onAnalyzeGrid'];
  private readonly presetStructureAnalysis?: StructureAnalysis;
  private readonly customAnalyzeStructure?: MockBackendOptions['onAnalyzeStructure'];
  private activeAnalysisSignal: { cancelled: boolean } | null = null;
  private engineGrid: Grid | null = null;
  private metronomeSettings: MetronomeSettings = { enabled: false, volume: 0.7 };
  private dirty = false;
  private pendingOpenFile: string | null = null;
  private readonly closeListeners = new Set<() => void>();
  private readonly openFileListeners = new Set<() => void>();
  private readonly recentsListeners = new Set<(entries: RecentProjectEntry[]) => void>();
  private recents: RecentProjectEntry[] = [];
  private readonly savedProjects = new Map<
    string,
    { project: Project; audioStatus?: ProjectAudioStatus }
  >();
  private readonly recoverySnapshots = new Map<
    string,
    { project: Project; filePath: string | null; savedAt: string; audioStatus?: ProjectAudioStatus }
  >();
  private readonly exportedFiles = new Map<string, string | Uint8Array>();
  private readonly inputDevices: InputDeviceInfo[];
  private readonly failRecording: boolean;
  private readonly importStepMs: number;
  private readonly mlSupported: boolean;
  private readonly mlDownloadStepMs: number;
  private readonly mlDownloadError: string | undefined;
  private readonly mlInstalled: Set<MlModelVariant>;
  private readonly mlDownloads = new Map<MlModelVariant, { cancelled: boolean }>();
  private recordingState: 'idle' | 'monitoring' | 'recording' = 'idle';
  private recordingStartedAt: number | null = null;
  private recordingIntentSec = 0;
  private recordingMode: RecordingMode = 'playhead';
  /** Simulated take WAV paths that "exist on disk" in the demo (S13). */
  private readonly takeFiles = new Set<string>();
  /** Last take mix handed to the mock engine (tests, S13). */
  lastTakeMix: TakeMixInput[] = [];
  private readonly aiKeys = new Map<string, string>();
  private readonly updateMode: NonNullable<MockBackendOptions['update']>;
  private readonly updateStepMs: number;
  private readonly updateListeners = new Set<(info: UpdateInfo) => void>();
  private pendingUpdate: UpdateInfo | null = null;
  private readonly aiRunSignals = new Map<string, { cancelled: boolean }>();
  private readonly customAiRun?: MockBackendOptions['onAiRun'];
  private pickedProjectFile: string | null = '/demo/Nachtlicht.lwh';
  private pickedSaveProjectFile: string | null = '/demo/Nachtlicht.lwh';
  private pickedSavePackageFile: string | null = '/demo/Nachtlicht.lwhz';
  private pickedDirectory: string | null = '/demo/unpacked';
  private pickedExportFile: string | null = '/demo/Nachtlicht.txt';

  /** Last menu passed to {@link setMenu} (tests and debugging). */
  menu: MenuItemSpec[] = [];
  /** Action callback of the last menu (lets tests "click" menu items). */
  menuAction: ((id: CommandId) => void) | null = null;
  /** Recent-item callback of the last menu (lets tests "click" recent items). */
  menuRecentAction: ((path: string) => void) | null = null;
  /** Calls to side-effect methods, for tests. */
  readonly calls: string[] = [];

  constructor(options: MockBackendOptions = {}) {
    const platform: Platform = platformFromUserAgent(globalThis.navigator.userAgent);
    this.info = {
      version: import.meta.env.LWH_VERSION,
      platform,
      arch: 'demo',
      portable: false,
      paths: {
        config: '(demo)/config',
        data: '(demo)/user',
        cache: '(demo)/cache',
        logs: '(demo)/logs',
        recovery: '(demo)/recovery',
      },
      ...options.info,
    };
    this.window = options.window ?? 'main';
    this.persist = options.persist ?? false;
    this.pickedAudioFile =
      options.pickedAudioFile !== undefined
        ? options.pickedAudioFile
        : '/demo/Sunset Boulevard.mp3';
    this.customImport = options.onImportAudio;
    this.presetGridAnalysis = options.gridAnalysis;
    this.customAnalyze = options.onAnalyzeGrid;
    this.presetStructureAnalysis = options.structureAnalysis;
    this.customAnalyzeStructure = options.onAnalyzeStructure;
    this.devices = options.audioDevices ?? [
      { id: 'mock-default', name: 'Studio Output (Demo)', isDefault: true },
      { id: 'mock-headphones', name: 'Headphones (Demo)', isDefault: false },
    ];
    this.inputDevices = options.recordingDevices ?? [
      { id: 'mock-mic', name: 'Demo Microphone', isDefault: true },
      { id: 'mock-line', name: 'Demo Line-In', isDefault: false },
    ];
    this.failRecording = options.failRecording ?? false;
    this.updateMode = options.update ?? 'none';
    this.updateStepMs = options.updateStepMs ?? 150;
    if (options.recents) this.recents = options.recents.map((r) => ({ ...r }));
    this.importStepMs = options.importStepMs ?? 0;
    this.mlSupported = options.mlSupported ?? true;
    this.mlDownloadStepMs = options.mlDownloadStepMs ?? 120;
    this.mlDownloadError = options.mlDownloadError;
    let storedModels: MlModelVariant[] = [];
    if (this.persist) {
      try {
        storedModels = JSON.parse(
          globalThis.localStorage.getItem(ML_STORAGE_KEY) ?? '[]',
        ) as MlModelVariant[];
      } catch {
        storedModels = [];
      }
    }
    this.mlInstalled = new Set(options.mlInstalled ?? storedModels);
    // The demo project's seeded take exists on the simulated disk (S13).
    this.takeFiles.add(`${mockTakesDir('demo-project', null)}/demo-take-01.wav`);
    // The worst-case demo project carries the same take file name under its
    // own project id (S16/B37) – without this seed it showed „Datei fehlt“.
    for (const takeFile of options.takeFiles ?? []) this.takeFiles.add(takeFile);
    const storedSettings = this.persist ? loadStored() : {};
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...storedSettings,
      ...options.settings,
    };
    for (const [providerId, key] of Object.entries(options.aiKeys ?? {})) {
      this.aiKeys.set(providerId, key);
    }
    this.customAiRun = options.onAiRun;
    // Browser demo (persisted mock): offer one local demo provider so the AI
    // tab is usable without a real key – until the user edits providers.
    if (
      this.persist &&
      !('aiProviders' in storedSettings) &&
      options.settings?.aiProviders === undefined
    ) {
      this.settings = {
        ...this.settings,
        aiEnabled: true,
        aiProviders: [DEMO_AI_PROVIDER],
        aiDefaultProviderId: DEMO_AI_PROVIDER.id,
      };
      if (!this.aiKeys.has(DEMO_AI_PROVIDER.id)) {
        this.aiKeys.set(DEMO_AI_PROVIDER.id, 'demo-key');
      }
    }
    this.volume = this.settings.audioVolume / 100;
    this.channel =
      this.persist && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(CHANNEL_NAME)
        : null;
    this.channel?.addEventListener('message', (event: MessageEvent<Settings>) => {
      this.settings = event.data;
      this.emit();
    });
    this.stageChannel =
      this.persist && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(STAGE_CHANNEL_NAME)
        : null;
    this.stageChannel?.addEventListener('message', (event: MessageEvent<StageMessage>) => {
      this.onStageMessage(event.data);
    });
    if (this.persist) {
      try {
        const rec = globalThis.localStorage.getItem(RECENTS_STORAGE_KEY);
        if (rec && !options.recents) this.recents = JSON.parse(rec) as RecentProjectEntry[];
        const snap = globalThis.localStorage.getItem(RECOVERY_STORAGE_KEY);
        if (snap) {
          const parsed = JSON.parse(snap) as [
            string,
            { project: Project; filePath: string | null; savedAt: string },
          ][];
          for (const [id, entry] of parsed) {
            // Persisted demo storage is user-writable: drop an invalid grid
            // like the IPC load path instead of resurrecting it.
            const gridError = entry.project.grid ? validateGrid(entry.project.grid) : null;
            if (gridError) {
              this.log(
                'warn',
                `dropping invalid grid of recovered project ${entry.project.id}: ${gridError}`,
              );
              this.recoverySnapshots.set(id, {
                ...entry,
                project: { ...entry.project, grid: null },
              });
            } else {
              this.recoverySnapshots.set(id, entry);
            }
          }
        }
      } catch {
        // Ignore corrupt demo localStorage state.
      }
    }
  }

  /** Browser demo: the stage tab mirrors the main tab's playback and project. */
  private onStageMessage(message: StageMessage) {
    if (this.window === 'stage') {
      if (message.type === 'snapshot') {
        for (const listener of this.stageListeners) listener(message.snapshot);
      } else if (message.type === 'status') {
        for (const listener of this.playbackListeners) listener(message.status);
      }
      return;
    }
    if (this.window !== 'main') return;
    if (message.type === 'request') {
      for (const listener of this.stageRequestListeners) listener();
      this.emitPlaybackStatus();
    } else if (message.type === 'play') {
      void this.playbackPlay().catch(() => undefined);
    } else if (message.type === 'pause') {
      void this.playbackPause();
    } else if (message.type === 'seek') {
      void this.playbackSeek(message.positionSec);
    } else if (message.type === 'countIn') {
      void this.playbackPlayCountIn(message.bars).catch(() => undefined);
    }
  }

  private postStage(message: StageMessage): boolean {
    if (!this.stageChannel) return false;
    this.stageChannel.postMessage(message);
    return true;
  }

  private emit() {
    for (const listener of this.listeners) listener({ ...this.settings });
  }

  private syncStatusTimer() {
    const playing = this.clock?.isPlaying ?? false;
    const listening = this.playbackListeners.size > 0 || this.stageChannel !== null;
    if (playing && listening && this.statusTimer === null) {
      this.statusTimer = setInterval(() => {
        this.emitPlaybackStatus();
        if (!(this.clock?.isPlaying ?? false)) {
          this.stopStatusTimer();
        }
      }, 33);
    } else if ((!playing || !listening) && this.statusTimer !== null) {
      this.stopStatusTimer();
    }
  }

  private stopStatusTimer() {
    if (this.statusTimer !== null) {
      clearInterval(this.statusTimer);
      this.statusTimer = null;
    }
  }

  private currentStatus(): PlaybackStatus {
    const positionSec = this.clock ? this.clock.position() : 0;
    const durationSec = this.clock ? this.clock.durationSec : 0;
    const state = !this.clock ? 'stopped' : this.clock.isPlaying ? 'playing' : 'paused';
    return {
      state,
      positionSec,
      durationSec,
      loop: { ...this.loopRange },
      countInSec: this.clock ? this.clock.countInRemaining() : 0,
    };
  }

  private emitPlaybackStatus() {
    if (this.window === 'stage') return;
    const snap = this.currentStatus();
    for (const listener of this.playbackListeners) {
      listener(snap);
    }
    this.postStage({ type: 'status', status: snap });
  }

  /** Test helper: configures what `pickAudioFile` will return next. */
  setMockPickedFile(path: string | null): void {
    this.pickedAudioFile = path;
  }

  /** Test helper: seeds loaded demo audio without running `importAudio`. */
  seedLoadedAudio(durationSec: number): PeakLevelInfo[] {
    const { levelsMeta, levelData } = buildMockPeakPyramid(durationSec);
    this.peakLevels = levelData;
    this.clock = new MockPlaybackClock(durationSec);
    this.loopRange = { startSec: 0, endSec: durationSec, enabled: false };
    this.stopStatusTimer();
    this.emitPlaybackStatus();
    return levelsMeta;
  }

  /** Test helper: simulates an OS audio device disconnect / reroute event. */
  emitDeviceChanged(payload: DeviceChangedPayload): void {
    if (payload.paused && this.clock?.isPlaying) {
      this.clock.pause();
      this.syncStatusTimer();
      this.emitPlaybackStatus();
    }
    for (const listener of this.deviceListeners) {
      listener(payload);
    }
  }

  appInfo(): Promise<AppInfo> {
    return Promise.resolve({ ...this.info, paths: { ...this.info.paths } });
  }

  systemAppearance(): Promise<SystemAppearance> {
    return Promise.resolve({ reduceTransparency: null });
  }

  openFolder(folder: AppFolder): Promise<void> {
    this.calls.push(`openFolder:${folder}`);
    return Promise.resolve();
  }

  quit(): Promise<void> {
    this.calls.push('quit');
    if (this.dirty) {
      for (const listener of this.closeListeners) listener();
    }
    return Promise.resolve();
  }

  confirmQuit(): Promise<void> {
    this.calls.push('confirmQuit');
    this.dirty = false;
    return Promise.resolve();
  }

  onCloseRequested(listener: () => void): Promise<Unlisten> {
    this.closeListeners.add(listener);
    return Promise.resolve(() => {
      this.closeListeners.delete(listener);
    });
  }

  private fileExportSeq = 0;
  private readonly fileExports = new Map<string, { path: string; chunks: Uint8Array[] }>();

  async updateCheck(): Promise<UpdateCheckResult> {
    this.calls.push('updateCheck');
    const currentVersion = this.info.version;
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (this.updateMode === 'error') {
      throw commandError('updateFailed', 'release manifest unreachable (demo)');
    }
    if (this.updateMode === 'notConfigured') {
      return { status: 'notConfigured', currentVersion, update: null };
    }
    if (this.updateMode === 'none') {
      return { status: 'upToDate', currentVersion, update: null };
    }
    const info: UpdateInfo = {
      version: nextMinorVersion(currentVersion),
      currentVersion,
      notes: DEMO_RELEASE_NOTES,
      date: '2026-12-10T12:00:00Z',
      portable: this.info.portable,
    };
    this.pendingUpdate = info;
    for (const listener of this.updateListeners) listener(info);
    return { status: 'available', currentVersion, update: info };
  }

  async updateInstall(onProgress?: (progress: UpdateProgress) => void): Promise<void> {
    this.calls.push('updateInstall');
    if (this.info.portable) {
      throw commandError('updatePortable', 'portable builds update by ZIP');
    }
    if (!this.pendingUpdate) throw commandError('updateNone', 'no pending update');
    const total = 18_000_000;
    for (let step = 1; step <= 4; step++) {
      await new Promise((resolve) => setTimeout(resolve, this.updateStepMs));
      onProgress?.({ phase: 'download', downloaded: (total * step) / 4, total });
    }
    onProgress?.({ phase: 'installing' });
    // The real app restarts here; the demo just stays.
  }

  updateOpenDownload(): Promise<void> {
    this.calls.push('updateOpenDownload');
    return this.pendingUpdate
      ? Promise.resolve()
      : Promise.reject(commandError('updateNone', 'no pending update'));
  }

  async releasesChangelog(since: string): Promise<ReleaseNotes[]> {
    this.calls.push(`releasesChangelog:${since}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
    if (this.updateMode === 'error') {
      throw commandError('updateFailed', 'release list unreachable (demo)');
    }
    const latest = this.pendingUpdate?.version ?? nextMinorVersion(since);
    return [
      {
        version: latest,
        name: `LWH ${latest}`,
        date: '2026-12-10T12:00:00Z',
        notes: DEMO_RELEASE_NOTES,
      },
      {
        version: nextPatchVersion(since),
        name: `LWH ${nextPatchVersion(since)}`,
        date: '2026-12-01T12:00:00Z',
        notes: '### Behoben\n\n- Der Einzähler startet wieder exakt auf der Eins.',
      },
    ];
  }

  onUpdateAvailable(listener: (info: UpdateInfo) => void): Promise<Unlisten> {
    this.updateListeners.add(listener);
    return Promise.resolve(() => {
      this.updateListeners.delete(listener);
    });
  }

  takePendingOpenFile(): Promise<string | null> {
    const next = this.pendingOpenFile;
    this.pendingOpenFile = null;
    return Promise.resolve(next);
  }

  onOpenFile(listener: () => void): Promise<Unlisten> {
    this.openFileListeners.add(listener);
    return Promise.resolve(() => {
      this.openFileListeners.delete(listener);
    });
  }

  /** Test helper: simulates OS/window close request. */
  triggerCloseRequested(): void {
    for (const listener of this.closeListeners) listener();
  }

  /** Test helper: simulates OS/single-instance file open. */
  triggerOpenFile(path: string): void {
    this.pendingOpenFile = path;
    for (const listener of this.openFileListeners) listener();
  }

  getSettings(): Promise<Settings> {
    return Promise.resolve({ ...this.settings });
  }

  updateSettings(patch: SettingsPatch): Promise<Settings> {
    this.settings = applySettingsPatch(this.settings, patch);
    this.volume = this.settings.audioVolume / 100;
    if (this.persist) {
      try {
        globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
      } catch {
        // Private mode or quota: the demo keeps working in memory.
      }
      this.channel?.postMessage(this.settings);
    }
    this.emit();
    return Promise.resolve({ ...this.settings });
  }

  onSettingsChanged(listener: (settings: Settings) => void): Promise<Unlisten> {
    this.listeners.add(listener);
    return Promise.resolve(() => {
      this.listeners.delete(listener);
    });
  }

  openSettingsWindow(): Promise<void> {
    this.calls.push('openSettingsWindow');
    if (this.persist) {
      const url = `${globalThis.location.pathname}${globalThis.location.search}#/settings`;
      globalThis.open(url, 'lwh-settings', 'width=640,height=480');
    }
    return Promise.resolve();
  }

  openStageWindow(): Promise<void> {
    this.calls.push('openStageWindow');
    if (this.persist) {
      const url = `${globalThis.location.pathname}${globalThis.location.search}#/stage`;
      globalThis.open(url, 'lwh-stage', 'width=1024,height=640');
    }
    return Promise.resolve();
  }

  /** Last snapshot published for the stage (tests). */
  stageSnapshot: StageSnapshot | null = null;

  publishStageSnapshot(snapshot: StageSnapshot): Promise<void> {
    this.stageSnapshot = snapshot;
    this.postStage({ type: 'snapshot', snapshot });
    return Promise.resolve();
  }

  onStageSnapshot(listener: (snapshot: StageSnapshot) => void): Promise<Unlisten> {
    this.stageListeners.add(listener);
    return Promise.resolve(() => {
      this.stageListeners.delete(listener);
    });
  }

  requestStageSnapshot(): Promise<void> {
    this.postStage({ type: 'request' });
    return Promise.resolve();
  }

  onStageSnapshotRequest(listener: () => void): Promise<Unlisten> {
    this.stageRequestListeners.add(listener);
    return Promise.resolve(() => {
      this.stageRequestListeners.delete(listener);
    });
  }

  pickAudioFile(filterName: string): Promise<string | null> {
    this.calls.push(`pickAudioFile:${filterName}`);
    return Promise.resolve(this.pickedAudioFile);
  }

  async importAudio(
    path: string,
    onProgress?: (progress: ImportProgress) => void,
  ): Promise<AudioImportResult> {
    this.calls.push(`importAudio:${path}`);
    if (this.activeImportSignal) {
      this.activeImportSignal.cancelled = true;
    }
    const signal = { cancelled: false };
    this.activeImportSignal = signal;

    try {
      if (this.customImport) {
        const result = await this.customImport(path, onProgress, signal);
        if (signal.cancelled) {
          throw commandError('cancelled', 'Audio import cancelled');
        }
        const { levelData } = buildMockPeakPyramid(result.audio.durationSec);
        this.peakLevels = levelData;
        this.clock = new MockPlaybackClock(result.audio.durationSec);
        this.loopRange = { startSec: 0, endSec: result.audio.durationSec, enabled: false };
        this.emitPlaybackStatus();
        return result;
      }

      const lower = path.toLowerCase();
      if (lower.includes('corrupt')) throw commandError('corruptFile', 'Simulated corrupt audio');
      if (lower.includes('missing')) throw commandError('notFound', 'Simulated missing audio file');
      if (lower.includes('toolong')) throw commandError('tooLong', 'Simulated 60+ min limit');

      const stages: ImportProgress[] = [
        { stage: 'hashing', percent: 5 },
        { stage: 'decoding', percent: 45 },
        { stage: 'resampling', percent: 75 },
        { stage: 'buildingPeaks', percent: 100 },
      ];
      for (const step of stages) {
        if (signal.cancelled) {
          throw commandError('cancelled', 'Audio import cancelled');
        }
        onProgress?.(step);
        if (this.importStepMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.importStepMs));
        } else {
          await Promise.resolve();
        }
      }

      const longAudioWarning = lower.includes('long');
      const durationSec = longAudioWarning ? 1500 : 192;
      const fileName = fileNameFromPath(path);
      const { levelsMeta, levelData, totalFrames } = buildMockPeakPyramid(durationSec);
      this.peakLevels = levelData;
      this.clock = new MockPlaybackClock(durationSec);
      this.loopRange = { startSec: 0, endSec: durationSec, enabled: false };
      this.stopStatusTimer();
      this.emitPlaybackStatus();

      return {
        audio: {
          path,
          fileName,
          hash: 'blake3:mock0000000000000000',
          durationSec,
          sampleRate: MOCK_SAMPLE_RATE,
          channels: 2,
        },
        metadata: {
          durationSec,
          sampleRate: MOCK_SAMPLE_RATE,
          channels: 2,
          codec: 'mp3',
          tags: lower.includes('tagged')
            ? { title: 'Tagged Demo Track', artist: 'Demo Producer' }
            : {},
        },
        peaks: {
          sampleRate: MOCK_SAMPLE_RATE,
          totalFrames,
          levels: levelsMeta,
        },
        longAudioWarning,
      };
    } finally {
      if (this.activeImportSignal === signal) {
        this.activeImportSignal = null;
      }
    }
  }

  cancelAudioImport(): Promise<void> {
    this.calls.push('cancelAudioImport');
    if (this.activeImportSignal) {
      this.activeImportSignal.cancelled = true;
    }
    return Promise.resolve();
  }

  getAudioPeaks(level: number): Promise<Int16Array> {
    const data = this.peakLevels[level];
    if (!data) {
      return Promise.reject(
        commandError('invalidArgument', `Peak level ${String(level)} not available`),
      );
    }
    return Promise.resolve(new Int16Array(data));
  }

  getAudioDevices(): Promise<AudioDeviceInfo[]> {
    return Promise.resolve(this.devices.map((d) => ({ ...d })));
  }

  async setAudioDevice(deviceId: string | null): Promise<void> {
    const matched = deviceId
      ? this.devices.find((d) => d.id === deviceId)
      : this.devices.find((d) => d.isDefault);
    if (deviceId && !matched) {
      throw commandError('audioDevice', `Unknown device ${deviceId}`);
    }
    await this.updateSettings({ audioOutputDevice: deviceId });
    this.emitDeviceChanged({
      deviceId: matched?.id ?? null,
      deviceName: matched?.name ?? null,
      reason: 'userSelected',
      paused: false,
    });
  }

  onAudioDeviceChanged(listener: (payload: DeviceChangedPayload) => void): Promise<Unlisten> {
    this.deviceListeners.add(listener);
    return Promise.resolve(() => {
      this.deviceListeners.delete(listener);
    });
  }

  playbackPlay(): Promise<void> {
    this.calls.push('playbackPlay');
    if (this.window === 'stage' && this.postStage({ type: 'play' })) return Promise.resolve();
    if (!this.clock) {
      return Promise.reject(commandError('invalidArgument', 'No audio loaded'));
    }
    this.clock.play();
    this.syncStatusTimer();
    this.emitPlaybackStatus();
    return Promise.resolve();
  }

  playbackPlayCountIn(bars: number): Promise<void> {
    this.calls.push(`playbackPlayCountIn:${String(bars)}`);
    if (this.window === 'stage' && this.postStage({ type: 'countIn', bars })) {
      return Promise.resolve();
    }
    if (!this.clock) {
      return Promise.reject(commandError('invalidArgument', 'No audio loaded'));
    }
    const grid = this.engineGrid;
    const seconds =
      grid && !this.clock.isPlaying ? countInSeconds(grid, this.clock.position(), bars) : 0;
    if (seconds > 0) this.clock.playCountIn(seconds);
    else this.clock.play();
    this.syncStatusTimer();
    this.emitPlaybackStatus();
    return Promise.resolve();
  }

  playbackPause(): Promise<void> {
    this.calls.push('playbackPause');
    if (this.window === 'stage' && this.postStage({ type: 'pause' })) return Promise.resolve();
    this.clock?.pause();
    this.syncStatusTimer();
    this.emitPlaybackStatus();
    return Promise.resolve();
  }

  playbackSeek(positionSec: number): Promise<void> {
    this.calls.push(`playbackSeek:${String(positionSec)}`);
    if (this.window === 'stage' && this.postStage({ type: 'seek', positionSec })) {
      return Promise.resolve();
    }
    this.clock?.seek(positionSec);
    this.emitPlaybackStatus();
    return Promise.resolve();
  }

  playbackSetLoop(loopRange: LoopRange): Promise<void> {
    this.loopRange = { ...loopRange };
    this.clock?.setLoop(
      loopRange.enabled ? { startSec: loopRange.startSec, endSec: loopRange.endSec } : null,
    );
    this.emitPlaybackStatus();
    return Promise.resolve();
  }

  playbackSetVolume(volume: number): Promise<void> {
    this.calls.push(`playbackSetVolume:${String(volume)}`);
    if (Number.isFinite(volume)) {
      this.volume = Math.max(0, Math.min(1, volume));
    }
    return Promise.resolve();
  }

  /** Test helper: current mock playback volume (`0..1`). */
  getMockVolume(): number {
    return this.volume;
  }

  subscribePlayback(listener: (status: PlaybackStatus) => void): Promise<PlaybackSubscription> {
    this.playbackListeners.add(listener);
    const initial = this.currentStatus();
    this.syncStatusTimer();
    return Promise.resolve({
      initial,
      unlisten: () => {
        this.playbackListeners.delete(listener);
        this.syncStatusTimer();
      },
    });
  }

  async analyzeGrid(onProgress?: (progress: AnalysisProgress) => void): Promise<GridAnalysis> {
    this.calls.push('analyzeGrid');
    if (!this.clock) {
      throw commandError('invalidArgument', 'No audio imported');
    }
    if (this.activeAnalysisSignal) {
      this.activeAnalysisSignal.cancelled = true;
    }
    const signal = { cancelled: false };
    this.activeAnalysisSignal = signal;
    try {
      if (this.customAnalyze) {
        const result = await this.customAnalyze(onProgress, signal);
        if (signal.cancelled) {
          throw commandError('cancelled', 'Grid analysis cancelled');
        }
        assertValidGridAnalysis(result);
        return result;
      }
      const stages: AnalysisProgress[] = [
        { stage: 'computingFeatures', percent: 20 },
        { stage: 'estimatingTempo', percent: 45 },
        { stage: 'trackingBeats', percent: 65 },
        { stage: 'fittingGrid', percent: 85 },
        { stage: 'detectingMeter', percent: 100 },
      ];
      for (const step of stages) {
        if (signal.cancelled) {
          throw commandError('cancelled', 'Grid analysis cancelled');
        }
        onProgress?.(step);
        await Promise.resolve();
      }
      const analysis: GridAnalysis = {
        ...(this.presetGridAnalysis ?? MOCK_GRID_ANALYSIS),
        method: this.mlSelectedMethod(),
      };
      assertValidGridAnalysis(analysis);
      return analysis;
    } finally {
      if (this.activeAnalysisSignal === signal) {
        this.activeAnalysisSignal = null;
      }
    }
  }

  async analyzeStructure(
    grid: Grid,
    onProgress?: (progress: AnalysisProgress) => void,
  ): Promise<StructureAnalysis> {
    this.calls.push('analyzeStructure');
    if (!this.clock) {
      throw commandError('invalidArgument', 'No audio imported');
    }
    if (this.activeAnalysisSignal) {
      this.activeAnalysisSignal.cancelled = true;
    }
    const signal = { cancelled: false };
    this.activeAnalysisSignal = signal;
    try {
      if (this.customAnalyzeStructure) {
        const result = await this.customAnalyzeStructure(grid, onProgress, signal);
        if (signal.cancelled) {
          throw commandError('cancelled', 'Structure analysis cancelled');
        }
        return result;
      }
      const stages: AnalysisProgress[] = [
        { stage: 'computingFeatures', percent: 25 },
        { stage: 'detectingSections', percent: 55 },
        { stage: 'estimatingVocalSpace', percent: 80 },
        { stage: 'estimatingKey', percent: 100 },
      ];
      for (const step of stages) {
        if (signal.cancelled) {
          throw commandError('cancelled', 'Structure analysis cancelled');
        }
        onProgress?.(step);
        await Promise.resolve();
      }
      const preset = this.presetStructureAnalysis;
      return preset
        ? {
            ...preset,
            sections: preset.sections.map((s) => ({ ...s })),
            vocalSpace: [...preset.vocalSpace],
          }
        : createMockStructureAnalysis(grid, this.clock.durationSec);
    } finally {
      if (this.activeAnalysisSignal === signal) {
        this.activeAnalysisSignal = null;
      }
    }
  }

  private mlStatusNow(): MlStatus {
    return {
      supported: this.mlSupported,
      modelsDir: `${this.info.paths.data}/models`,
      models: (['small0', 'final0'] as const).map((variant) => ({
        variant,
        installed: this.mlInstalled.has(variant),
        bytes: MOCK_ML_MODEL_BYTES[variant],
        downloading: this.mlDownloads.has(variant),
      })),
    };
  }

  private persistMlModels(): void {
    if (!this.persist) return;
    try {
      globalThis.localStorage.setItem(ML_STORAGE_KEY, JSON.stringify([...this.mlInstalled]));
    } catch {
      // Demo only.
    }
  }

  /** Analyser the next grid analysis uses (mirrors Rust `selected_method`). */
  private mlSelectedMethod(): AnalysisMethod {
    const variant = this.settings.mlModelVariant;
    return this.mlSupported && this.settings.mlAnalysisEnabled && this.mlInstalled.has(variant)
      ? variant
      : 'dsp';
  }

  mlStatus(): Promise<MlStatus> {
    this.calls.push('mlStatus');
    return Promise.resolve(this.mlStatusNow());
  }

  async mlInstallModel(
    variant: MlModelVariant,
    onProgress?: (progress: MlDownloadProgress) => void,
  ): Promise<MlStatus> {
    this.calls.push(`mlInstallModel:${variant}`);
    if (!this.mlSupported) {
      throw commandError('mlUnavailable', 'this build has no ml support');
    }
    if (this.mlInstalled.has(variant)) return this.mlStatusNow();
    if (this.mlDownloads.has(variant)) {
      throw commandError('invalidArgument', 'download already running');
    }
    const signal = { cancelled: false };
    this.mlDownloads.set(variant, signal);
    const total = MOCK_ML_MODEL_BYTES[variant];
    try {
      const steps = 10;
      for (let i = 0; i <= steps; i += 1) {
        if (signal.cancelled) throw commandError('cancelled', 'download cancelled');
        onProgress?.({
          variant,
          receivedBytes: Math.round((total * i) / steps),
          totalBytes: total,
        });
        await new Promise((resolve) => setTimeout(resolve, this.mlDownloadStepMs));
      }
      if (signal.cancelled) throw commandError('cancelled', 'download cancelled');
      if (this.mlDownloadError) {
        throw commandError(this.mlDownloadError, 'simulated download failure');
      }
      this.mlInstalled.add(variant);
      this.persistMlModels();
    } finally {
      this.mlDownloads.delete(variant);
    }
    return this.mlStatusNow();
  }

  mlCancelInstall(variant: MlModelVariant): Promise<void> {
    this.calls.push(`mlCancelInstall:${variant}`);
    const signal = this.mlDownloads.get(variant);
    if (signal) signal.cancelled = true;
    return Promise.resolve();
  }

  mlRemoveModel(variant: MlModelVariant): Promise<MlStatus> {
    this.calls.push(`mlRemoveModel:${variant}`);
    const signal = this.mlDownloads.get(variant);
    if (signal) signal.cancelled = true;
    this.mlInstalled.delete(variant);
    this.persistMlModels();
    return Promise.resolve(this.mlStatusNow());
  }

  cancelAnalysis(): Promise<void> {
    this.calls.push('cancelAnalysis');
    if (this.activeAnalysisSignal) {
      this.activeAnalysisSignal.cancelled = true;
    }
    return Promise.resolve();
  }

  engineSetGrid(grid: Grid | null): Promise<void> {
    // Sink, deliberately not validated: the mock records what the store
    // sent (producers are guarded; Rust validates on the real engine).
    this.calls.push(`engineSetGrid:${grid ? String(grid.bpm) : 'none'}`);
    this.engineGrid = grid ? { ...grid } : null;
    return Promise.resolve();
  }

  /** Test helper: grid last pushed to the mock engine. */
  getMockEngineGrid(): Grid | null {
    return this.engineGrid ? { ...this.engineGrid } : null;
  }

  engineSetMetronome(settings: MetronomeSettings): Promise<void> {
    this.calls.push(
      `engineSetMetronome:${settings.enabled ? 'on' : 'off'}:${String(settings.volume)}`,
    );
    this.metronomeSettings = { ...settings };
    return Promise.resolve();
  }

  /** Test helper: metronome settings last pushed to the mock engine. */
  getMockMetronome(): MetronomeSettings {
    return { ...this.metronomeSettings };
  }

  analyzeLines(language: SongLanguage, lines: string[]): Promise<LinePhonetics[]> {
    this.calls.push(`analyzeLines:${language}:${String(lines.length)}`);
    return Promise.resolve(lines.map((line) => analyzeLineHeuristic(language, line)));
  }

  phoneticsWord(language: SongLanguage, word: string): Promise<WordPhonetics | null> {
    this.calls.push(`phoneticsWord:${language}:${word}`);
    const user = this.userLexicon[language].get(word.trim().toLowerCase());
    return Promise.resolve(demoPhoneticsWord(language, word, user));
  }

  rhymesFind(language: SongLanguage, word: string, query: RhymeQuery): Promise<RhymeSuggestion[]> {
    this.calls.push(`rhymesFind:${language}:${word}`);
    return Promise.resolve(demoRhymes(language, word, query));
  }

  analyzeRhymes(language: SongLanguage, lines: string[]) {
    this.calls.push(`analyzeRhymes:${language}:${String(lines.length)}`);
    return Promise.resolve(demoRhymeAnalysis(language, lines));
  }

  findSynonyms(language: SongLanguage, word: string): Promise<string[]> {
    this.calls.push(`findSynonyms:${language}:${word}`);
    return Promise.resolve(demoSynonyms(language, word));
  }

  private sortedLexicon(language: SongLanguage): UserLexiconEntry[] {
    return [...this.userLexicon[language].values()].sort((a, b) =>
      a.word.toLowerCase().localeCompare(b.word.toLowerCase()),
    );
  }

  userLexiconList(language: SongLanguage): Promise<UserLexiconEntry[]> {
    return Promise.resolve(this.sortedLexicon(language));
  }

  userLexiconSet(language: SongLanguage, entry: UserLexiconEntry): Promise<UserLexiconEntry[]> {
    const word = entry.word.trim();
    if (!word || (entry.ipa == null && entry.syllables == null)) {
      return Promise.reject(
        commandError('invalidArgument', 'user lexicon: give a pronunciation or a syllable count'),
      );
    }
    this.userLexicon[language].set(word.toLowerCase(), { ...entry, word });
    return Promise.resolve(this.sortedLexicon(language));
  }

  userLexiconRemove(language: SongLanguage, word: string): Promise<UserLexiconEntry[]> {
    this.userLexicon[language].delete(word.trim().toLowerCase());
    return Promise.resolve(this.sortedLexicon(language));
  }

  onFileDrop(listener: (event: FileDropEvent) => void): Promise<Unlisten> {
    let dragDepth = 0;

    const hasFiles = (event: DragEvent): boolean => {
      const types = event.dataTransfer?.types;
      if (!types) return false;
      return Array.from(types).includes('Files');
    };

    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth++;
      if (dragDepth === 1) {
        listener({ type: 'enter', paths: [] });
      }
    };

    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
      listener({ type: 'over' });
    };

    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        listener({ type: 'leave' });
      }
    };

    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth = 0;
      const files = Array.from(event.dataTransfer?.files ?? []);
      listener({ type: 'drop', paths: files.map((file) => file.name) });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);

    return Promise.resolve(() => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    });
  }

  showWindow(): Promise<void> {
    return Promise.resolve();
  }

  closeWindow(): Promise<void> {
    this.calls.push('closeWindow');
    if (this.persist) globalThis.close();
    return Promise.resolve();
  }

  setWindowTitle(title: string): Promise<void> {
    document.title = title;
    return Promise.resolve();
  }

  async toggleFullscreen(): Promise<void> {
    this.calls.push('toggleFullscreen');
    if (!this.persist) return;
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }

  isFullscreen(): Promise<boolean> {
    return Promise.resolve(typeof document !== 'undefined' && Boolean(document.fullscreenElement));
  }

  minimizeWindow(): Promise<void> {
    this.calls.push('minimizeWindow');
    return Promise.resolve();
  }

  toggleMaximizeWindow(): Promise<void> {
    this.calls.push('toggleMaximizeWindow');
    return Promise.resolve();
  }

  setMenu(
    items: MenuItemSpec[],
    onAction: (id: CommandId) => void,
    onRecent?: (path: string) => void,
  ): Promise<void> {
    this.menu = items;
    this.menuAction = onAction;
    this.menuRecentAction = onRecent ?? null;
    // Browser demo / E2E (S15): menu-only commands such as „Über LWH“ have
    // no shortcut; Playwright clicks them through this hook (mock only).
    if (this.persist) {
      (globalThis as { __lwhMenu?: (id: CommandId) => void }).__lwhMenu = onAction;
    }
    return Promise.resolve();
  }

  /** Test helpers for S09 project/export flows. */
  setMockProjectDialogs(opts: {
    projectFile?: string | null;
    saveProjectFile?: string | null;
    savePackageFile?: string | null;
    directory?: string | null;
    exportFile?: string | null;
  }): void {
    if (opts.projectFile !== undefined) this.pickedProjectFile = opts.projectFile;
    if (opts.saveProjectFile !== undefined) this.pickedSaveProjectFile = opts.saveProjectFile;
    if (opts.savePackageFile !== undefined) this.pickedSavePackageFile = opts.savePackageFile;
    if (opts.directory !== undefined) this.pickedDirectory = opts.directory;
    if (opts.exportFile !== undefined) this.pickedExportFile = opts.exportFile;
  }

  seedMockProjectFile(
    path: string,
    project: Project,
    audioStatus: ProjectAudioStatus = 'ok',
  ): void {
    assertValidProjectGrid(project, 'seedMockProjectFile');
    this.savedProjects.set(path, { project, audioStatus });
  }

  seedMockRecovery(
    project: Project,
    filePath: string | null = null,
    audioStatus: ProjectAudioStatus = 'ok',
  ): void {
    assertValidProjectGrid(project, 'seedMockRecovery');
    this.recoverySnapshots.set(project.id, {
      project,
      filePath,
      savedAt: new Date().toISOString(),
      audioStatus,
    });
    this.persistRecovery();
  }

  getMockSavedProject(path: string): Project | undefined {
    return this.savedProjects.get(path)?.project;
  }

  getMockExportedFile(path: string): string | Uint8Array | undefined {
    return this.exportedFiles.get(path);
  }

  getMockDirty(): boolean {
    return this.dirty;
  }

  private persistRecents(): void {
    if (!this.persist) return;
    try {
      globalThis.localStorage.setItem(RECENTS_STORAGE_KEY, JSON.stringify(this.recents));
    } catch {
      // Ignore quota errors.
    }
  }

  private persistRecovery(): void {
    if (!this.persist) return;
    try {
      globalThis.localStorage.setItem(
        RECOVERY_STORAGE_KEY,
        JSON.stringify([...this.recoverySnapshots.entries()]),
      );
    } catch {
      // Ignore quota errors.
    }
  }

  private recordRecent(path: string, title: string, modifiedAt: string): void {
    this.recents = [
      { path, title, modifiedAt, exists: true },
      ...this.recents.filter((r) => r.path.toLowerCase() !== path.toLowerCase()),
    ].slice(0, 10);
    this.persistRecents();
    for (const listener of this.recentsListeners) {
      listener(this.recents.map((r) => ({ ...r })));
    }
  }

  pickProjectFile(filterName: string): Promise<string | null> {
    this.calls.push(`pickProjectFile:${filterName}`);
    return Promise.resolve(this.pickedProjectFile);
  }

  pickSaveProjectFile(filterName: string, defaultPath?: string): Promise<string | null> {
    this.calls.push(`pickSaveProjectFile:${filterName}:${defaultPath ?? ''}`);
    return Promise.resolve(this.pickedSaveProjectFile);
  }

  pickSavePackageFile(filterName: string, defaultPath?: string): Promise<string | null> {
    this.calls.push(`pickSavePackageFile:${filterName}:${defaultPath ?? ''}`);
    return Promise.resolve(this.pickedSavePackageFile);
  }

  pickDirectory(title?: string): Promise<string | null> {
    this.calls.push(`pickDirectory:${title ?? ''}`);
    return Promise.resolve(this.pickedDirectory);
  }

  pickExportFile(
    filterName: string,
    extension: string,
    defaultPath?: string,
  ): Promise<string | null> {
    this.calls.push(`pickExportFile:${filterName}:${extension}:${defaultPath ?? ''}`);
    return Promise.resolve(this.pickedExportFile);
  }

  saveProject(project: Project, path: string): Promise<Project> {
    this.calls.push(`saveProject:${path}`);
    const gridError = projectGridError(project);
    if (gridError) {
      return Promise.reject(commandError('invalidArgument', `invalid grid: ${gridError}`));
    }
    const saved: Project = {
      ...project,
      audio: {
        ...project.audio,
        relativePath: project.audio.fileName,
      },
    };
    this.savedProjects.set(path, { project: saved, audioStatus: 'ok' });
    this.recordRecent(path, saved.meta.title, saved.meta.modifiedAt);
    this.recoverySnapshots.delete(saved.id);
    this.persistRecovery();
    this.dirty = false;
    return Promise.resolve(saved);
  }

  openProject(path: string): Promise<ProjectOpenResult> {
    this.calls.push(`openProject:${path}`);
    const entry = this.savedProjects.get(path);
    if (!entry) {
      return Promise.reject(commandError('notFound', `Mock project not found: ${path}`));
    }
    this.recordRecent(path, entry.project.meta.title, entry.project.meta.modifiedAt);
    const status = entry.audioStatus ?? 'ok';
    return Promise.resolve({
      project: entry.project,
      filePath: path,
      audioStatus: status,
      resolvedAudioPath: status === 'missing' ? null : entry.project.audio.path,
      actualAudioHash:
        status === 'missing'
          ? null
          : status === 'hashMismatch'
            ? 'blake3:different'
            : entry.project.audio.hash,
    });
  }

  checkAudioHash(path: string, expectedHash: string): Promise<AudioHashCheck> {
    this.calls.push(`checkAudioHash:${path}`);
    const actualHash = path.toLowerCase().includes('mismatch') ? 'blake3:different' : expectedHash;
    return Promise.resolve({ matches: actualHash === expectedHash, actualHash });
  }

  setDirty(dirty: boolean): Promise<void> {
    this.dirty = dirty;
    return Promise.resolve();
  }

  exportPackage(project: Project, destPath: string, takesDir: string | null): Promise<void> {
    this.calls.push(`exportPackage:${destPath}:${takesDir ?? ''}`);
    const gridError = projectGridError(project);
    if (gridError) {
      return Promise.reject(commandError('invalidArgument', `invalid grid: ${gridError}`));
    }
    this.savedProjects.set(destPath, { project, audioStatus: 'ok' });
    return Promise.resolve();
  }

  openPackage(packagePath: string, extractDir: string): Promise<ProjectOpenResult> {
    this.calls.push(`openPackage:${packagePath}:${extractDir}`);
    const entry = this.savedProjects.get(packagePath);
    if (!entry) {
      return Promise.reject(commandError('notFound', `Mock package not found: ${packagePath}`));
    }
    const lwhPath = `${extractDir}/${fileNameFromPath(packagePath).replace(/\.lwhz$/i, '.lwh')}`;
    this.savedProjects.set(lwhPath, entry);
    this.recordRecent(lwhPath, entry.project.meta.title, entry.project.meta.modifiedAt);
    return Promise.resolve({
      project: entry.project,
      filePath: lwhPath,
      audioStatus: 'ok',
      resolvedAudioPath: entry.project.audio.path,
      actualAudioHash: entry.project.audio.hash,
    });
  }

  listRecents(): Promise<RecentProjectEntry[]> {
    return Promise.resolve(this.recents.map((r) => ({ ...r })));
  }

  clearRecents(): Promise<RecentProjectEntry[]> {
    this.recents = [];
    this.persistRecents();
    for (const listener of this.recentsListeners) listener([]);
    return Promise.resolve([]);
  }

  removeRecent(path: string): Promise<RecentProjectEntry[]> {
    this.recents = this.recents.filter((r) => r.path.toLowerCase() !== path.toLowerCase());
    this.persistRecents();
    for (const listener of this.recentsListeners) {
      listener(this.recents.map((r) => ({ ...r })));
    }
    return Promise.resolve(this.recents.map((r) => ({ ...r })));
  }

  onRecentsChanged(listener: (entries: RecentProjectEntry[]) => void): Promise<Unlisten> {
    this.recentsListeners.add(listener);
    return Promise.resolve(() => {
      this.recentsListeners.delete(listener);
    });
  }

  saveRecovery(project: Project, filePath: string | null): Promise<void> {
    this.calls.push(`saveRecovery:${project.id}`);
    const gridError = projectGridError(project);
    if (gridError) {
      return Promise.reject(commandError('invalidArgument', `invalid grid: ${gridError}`));
    }
    this.recoverySnapshots.set(project.id, {
      project,
      filePath,
      savedAt: new Date().toISOString(),
    });
    this.persistRecovery();
    return Promise.resolve();
  }

  listRecoveries(): Promise<RecoveryEntry[]> {
    const entries = [...this.recoverySnapshots.values()]
      .map((snap) => ({
        id: snap.project.id,
        title: snap.project.meta.title,
        filePath: snap.filePath,
        savedAt: snap.savedAt,
      }))
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    return Promise.resolve(entries);
  }

  loadRecovery(id: string): Promise<ProjectOpenResult> {
    this.calls.push(`loadRecovery:${id}`);
    const snap = this.recoverySnapshots.get(id);
    if (!snap) {
      return Promise.reject(commandError('notFound', `Recovery snapshot not found: ${id}`));
    }
    const status = snap.audioStatus ?? 'ok';
    return Promise.resolve({
      project: snap.project,
      filePath: snap.filePath,
      audioStatus: status,
      resolvedAudioPath: status === 'missing' ? null : snap.project.audio.path,
      actualAudioHash:
        status === 'missing'
          ? null
          : status === 'hashMismatch'
            ? 'blake3:different'
            : snap.project.audio.hash,
    });
  }

  discardRecovery(id: string): Promise<void> {
    this.calls.push(`discardRecovery:${id}`);
    this.recoverySnapshots.delete(id);
    this.persistRecovery();
    return Promise.resolve();
  }

  renderExportText(project: Project, options: ExportTextOptions): Promise<string> {
    try {
      return Promise.resolve(renderMockTextExport(project, options, this.info.version));
    } catch (error) {
      return Promise.reject(commandError('invalidArgument', String(error)));
    }
  }

  writeExportText(path: string, content: string): Promise<void> {
    this.calls.push(`writeExportText:${path}`);
    this.exportedFiles.set(path, content);
    if (this.persist && typeof document !== 'undefined') {
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileNameFromPath(path);
      link.click();
      URL.revokeObjectURL(url);
    }
    return Promise.resolve();
  }

  audioExportPrepare(): Promise<{ sampleRate: number; channels: number; frames: number }> {
    this.calls.push('audioExportPrepare');
    const durationSec = this.clock?.durationSec ?? 0;
    if (durationSec <= 0) {
      return Promise.reject(commandError('invalidArgument', 'no audio imported'));
    }
    return Promise.resolve({
      sampleRate: 48_000,
      channels: 2,
      frames: Math.round(durationSec * 48_000),
    });
  }

  audioExportChunk(startFrame: number, frameCount: number): Promise<Float32Array> {
    this.calls.push(`audioExportChunk:${String(startFrame)}:${String(frameCount)}`);
    const total = Math.round((this.clock?.durationSec ?? 0) * 48_000);
    const count = Math.max(0, Math.min(frameCount, total - startFrame));
    // Demo/test audio is silent; the real backend streams the decoded beat.
    return Promise.resolve(new Float32Array(count * 2));
  }

  exportFileBegin(path: string): Promise<string> {
    this.calls.push(`exportFileBegin:${path}`);
    const token = `mock-export-${String(++this.fileExportSeq)}`;
    this.fileExports.set(token, { path, chunks: [] });
    return Promise.resolve(token);
  }

  exportFileAppend(token: string, bytes: Uint8Array): Promise<void> {
    this.calls.push(`exportFileAppend:${token}:${String(bytes.byteLength)}`);
    const pending = this.fileExports.get(token);
    if (!pending) {
      return Promise.reject(commandError('invalidArgument', 'unknown export token'));
    }
    pending.chunks.push(new Uint8Array(bytes));
    return Promise.resolve();
  }

  exportFileFinish(token: string): Promise<void> {
    const pending = this.fileExports.get(token);
    if (!pending) {
      return Promise.reject(commandError('invalidArgument', 'unknown export token'));
    }
    this.fileExports.delete(token);
    this.calls.push(`exportFileFinish:${pending.path}`);
    const total = pending.chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of pending.chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.exportedFiles.set(pending.path, bytes);
    return Promise.resolve();
  }

  exportFileAbort(token: string): Promise<void> {
    this.calls.push(`exportFileAbort:${token}`);
    this.fileExports.delete(token);
    return Promise.resolve();
  }

  writeExportBinary(path: string, bytes: Uint8Array): Promise<void> {
    this.calls.push(`writeExportBinary:${path}`);
    this.exportedFiles.set(path, bytes);
    if (this.persist && typeof document !== 'undefined') {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileNameFromPath(path);
      link.click();
      URL.revokeObjectURL(url);
    }
    return Promise.resolve();
  }

  private aiProviderOrThrow(providerId: string, requireEnabled: boolean): AiProviderConfig {
    if (requireEnabled && !this.settings.aiEnabled) {
      throw commandError('aiNotConfigured', 'the AI assistant is switched off');
    }
    const provider = this.settings.aiProviders.find((p) => p.id === providerId);
    if (!provider) {
      throw commandError('aiNotConfigured', `unknown provider “${providerId}”`);
    }
    return provider;
  }

  aiSetKey(providerId: string, key: string | null): Promise<boolean> {
    try {
      this.aiProviderOrThrow(providerId, false);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const trimmed = key?.trim() ?? '';
    if (trimmed === '') {
      this.aiKeys.delete(providerId);
      return Promise.resolve(false);
    }
    this.aiKeys.set(providerId, trimmed);
    return Promise.resolve(true);
  }

  aiProviderStatuses(): Promise<AiProviderStatus[]> {
    return Promise.resolve(
      this.settings.aiProviders.map((provider) => ({
        id: provider.id,
        hasKey: this.aiKeys.has(provider.id),
      })),
    );
  }

  aiListModels(providerId: string): Promise<string[]> {
    let provider: AiProviderConfig;
    try {
      provider = this.aiProviderOrThrow(providerId, true);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const models = [provider.model, 'demo-model-a', 'demo-model-b'].filter(
      (model, index, list) => model !== '' && list.indexOf(model) === index,
    );
    return Promise.resolve(models);
  }

  aiTestConnection(providerId: string): Promise<AiTestResult> {
    return this.aiListModels(providerId).then((models) => {
      const provider = this.settings.aiProviders.find((entry) => entry.id === providerId);
      const configured = provider?.model ?? '';
      return {
        providerId,
        modelCount: models.length,
        modelListAvailable: true,
        configuredModelListed: configured === '' ? null : models.includes(configured),
      };
    });
  }

  async aiRun(request: AiRunRequest, onDelta?: (delta: string) => void): Promise<AiSuggestion[]> {
    const provider = this.aiProviderOrThrow(request.providerId ?? '', true);
    if (provider.kind !== 'openaiCompatible' && !this.aiKeys.has(provider.id)) {
      throw commandError('aiNoKey', 'no API key stored for this provider');
    }
    const signal = { cancelled: false };
    const requestId = request.requestId ?? '';
    if (requestId) this.aiRunSignals.set(requestId, signal);
    try {
      if (this.customAiRun) {
        return await this.customAiRun(request, onDelta, signal);
      }
      const texts = demoAiSuggestions(request);
      const payload = JSON.stringify({ suggestions: texts });
      const third = Math.max(1, Math.ceil(payload.length / 3));
      for (let at = 0; at < payload.length; at += third) {
        if (signal.cancelled) {
          throw commandError('cancelled', 'AI request cancelled');
        }
        onDelta?.(payload.slice(at, at + third));
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
      if (signal.cancelled) {
        throw commandError('cancelled', 'AI request cancelled');
      }
      const language = request.language ?? 'de';
      const target = request.targetSyllables ?? null;
      // Like Rust (S15): a flexible range instead of an exact count.
      const tolerance = target === null ? 0 : target >= 14 ? 2 : 1;
      return texts.map((text) => {
        const syllables = analyzeLineHeuristic(language, text).syllables;
        return {
          text,
          syllables,
          targetSyllables: target,
          syllableTolerance: tolerance,
          matchesSyllables: target !== null && Math.abs(syllables - target) <= tolerance,
          rhymeTarget: null,
          rhymeKind: null,
          rhymeScore: null,
        };
      });
    } finally {
      if (requestId) this.aiRunSignals.delete(requestId);
    }
  }

  aiCancel(requestId: string): Promise<void> {
    const signal = this.aiRunSignals.get(requestId);
    if (signal) signal.cancelled = true;
    return Promise.resolve();
  }

  private recordingElapsedSec(): number {
    return this.recordingStartedAt === null
      ? 0
      : Math.max(0, (performance.now() - this.recordingStartedAt) / 1000);
  }

  private recordingAutoStopped(): boolean {
    if (this.recordingState !== 'recording' || this.recordingMode !== 'loop') return false;
    const loopLen = this.loopRange.endSec - this.loopRange.startSec;
    return loopLen > 0 && this.recordingElapsedSec() >= loopLen;
  }

  getRecordingDevices(): Promise<InputDeviceInfo[]> {
    return Promise.resolve(this.inputDevices.map((d) => ({ ...d })));
  }

  async setRecordingDevice(deviceId: string | null): Promise<void> {
    this.calls.push(`setRecordingDevice:${deviceId ?? 'default'}`);
    if (deviceId && !this.inputDevices.some((d) => d.id === deviceId)) {
      throw commandError('noInputDevice', `Unknown input device ${deviceId}`);
    }
    await this.updateSettings({ audioInputDevice: deviceId });
  }

  recordingMonitorStart(): Promise<void> {
    this.calls.push('recordingMonitorStart');
    if (this.failRecording) {
      return Promise.reject(commandError('microphoneDenied', 'Mock microphone is blocked'));
    }
    if (this.recordingState === 'idle') this.recordingState = 'monitoring';
    return Promise.resolve();
  }

  recordingMonitorStop(): Promise<void> {
    this.calls.push('recordingMonitorStop');
    if (this.recordingState === 'monitoring') this.recordingState = 'idle';
    return Promise.resolve();
  }

  recordingStatus(): Promise<RecordingStatus> {
    const active = this.recordingState !== 'idle';
    const now = performance.now();
    const level = active ? Math.min(0.95, 0.55 + 0.35 * Math.sin(now / 280)) : 0;
    return Promise.resolve({
      state: this.recordingState,
      levelPeak: Math.max(0, level),
      levelRms: Math.max(0, level * 0.7),
      elapsedSec: this.recordingState === 'recording' ? this.recordingElapsedSec() : 0,
      autoStopped: this.recordingAutoStopped(),
    });
  }

  async recordingStart(mode: RecordingMode, countInBars: number): Promise<RecordingStartInfo> {
    this.calls.push(`recordingStart:${mode}:${String(countInBars)}`);
    if (this.failRecording) {
      throw commandError('microphoneDenied', 'Mock microphone is blocked');
    }
    if (!this.clock) {
      throw commandError('invalidArgument', 'No audio loaded');
    }
    if (this.recordingState === 'recording') {
      throw commandError('invalidArgument', 'Already recording');
    }
    // Like the native recorder (S13b): a running transport stops first so
    // the count-in applies.
    if (this.clock.isPlaying) await this.playbackPause();
    let intentSec: number;
    if (mode === 'loop') {
      if (!(this.loopRange.enabled && this.loopRange.endSec > this.loopRange.startSec)) {
        throw commandError('invalidArgument', 'Loop punch needs an active loop');
      }
      intentSec = this.loopRange.startSec;
    } else {
      intentSec = this.clock.position();
    }
    this.recordingMode = mode;
    this.recordingIntentSec = intentSec;
    this.clock.seek(intentSec);
    if (countInBars > 0) await this.playbackPlayCountIn(countInBars);
    else await this.playbackPlay();
    this.recordingState = 'recording';
    this.recordingStartedAt = performance.now();
    const device =
      this.inputDevices.find((d) => d.id === this.settings.audioInputDevice) ??
      this.inputDevices.find((d) => d.isDefault) ??
      this.inputDevices[0];
    return { startSec: intentSec, deviceName: device?.name ?? 'Demo Microphone' };
  }

  async recordingStop(takesDir: string): Promise<RecordingResult> {
    this.calls.push(`recordingStop:${takesDir}`);
    if (this.recordingState !== 'recording') {
      throw commandError('invalidArgument', 'Not recording');
    }
    const durationSec = Math.max(0.05, this.recordingElapsedSec());
    const manualOffsetMs = this.settings.recordingOffsetMs;
    const startSec = Math.max(0, this.recordingIntentSec - 0.012 + manualOffsetMs / 1000);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    let fileName = `take-${stamp}.wav`;
    let counter = 2;
    while (this.takeFiles.has(`${takesDir}/${fileName}`)) {
      fileName = `take-${stamp}-${String(counter)}.wav`;
      counter += 1;
    }
    this.takeFiles.add(`${takesDir}/${fileName}`);
    this.recordingState = 'monitoring';
    this.recordingStartedAt = null;
    await this.playbackPause();
    return {
      fileName,
      startSec,
      durationSec,
      sampleRate: 48000,
      channels: 1,
      manualOffsetMs,
      compensationMs: Math.round((this.recordingIntentSec - startSec) * 1000),
      deviceName: 'Demo Microphone',
    };
  }

  async recordingCancel(): Promise<void> {
    this.calls.push('recordingCancel');
    if (this.recordingState === 'recording') {
      this.recordingState = 'monitoring';
      this.recordingStartedAt = null;
      await this.playbackPause();
    }
    return Promise.resolve();
  }

  takesDir(projectId: string, projectFilePath: string | null): Promise<string> {
    return Promise.resolve(mockTakesDir(projectId, projectFilePath));
  }

  setTakesMix(takes: TakeMixInput[]): Promise<string[]> {
    this.calls.push(`setTakesMix:${String(takes.length)}`);
    this.lastTakeMix = takes.map((t) => ({ take: { ...t.take }, path: t.path }));
    return Promise.resolve(takes.filter((t) => !this.takeFiles.has(t.path)).map((t) => t.take.id));
  }

  getTakePeaks(path: string): Promise<number[]> {
    if (!this.takeFiles.has(path)) {
      return Promise.reject(commandError('notFound', `Mock take not found: ${path}`));
    }
    return Promise.resolve(mockTakeEnvelope(path));
  }

  /** Whether a mock take WAV exists at `path` (tests). */
  hasTakeFile(path: string): boolean {
    return this.takeFiles.has(path);
  }

  deleteTakeFile(path: string): Promise<void> {
    this.calls.push(`deleteTakeFile:${path}`);
    this.takeFiles.delete(path);
    return Promise.resolve();
  }

  moveTakeFiles(
    fromDir: string,
    toDir: string,
    fileNames: string[],
    keepSource: boolean,
  ): Promise<string[]> {
    this.calls.push(`${keepSource ? 'copyTakeFiles' : 'moveTakeFiles'}:${fromDir}->${toDir}`);
    const failed: string[] = [];
    for (const name of fileNames) {
      const from = `${fromDir}/${name}`;
      const to = `${toDir}/${name}`;
      if (this.takeFiles.has(from)) {
        if (!keepSource) this.takeFiles.delete(from);
        this.takeFiles.add(to);
      } else if (!this.takeFiles.has(to)) {
        failed.push(name);
      }
    }
    return Promise.resolve(failed);
  }

  log(level: LogLevel, message: string): void {
    if (this.persist) console[level](`[lwh] ${message}`);
  }
}
