import { stripFileExtension } from '@/lib/audio/formats';
import type {
  AudioImportResult_Serialize as GeneratedAudioImportResult,
  Grid as GeneratedGrid,
  GridSource,
  KeyEstimate as GeneratedKeyEstimate,
  LineTiming as GeneratedLineTiming,
  OrphanedLyric,
  Project_Serialize as GeneratedProject,
  ProjectAudio_Serialize as GeneratedProjectAudio,
  ProjectLoop as GeneratedProjectLoop,
  ProjectMeta_Serialize as GeneratedProjectMeta,
  ProjectUiState_Serialize as GeneratedProjectUiState,
  Section as GeneratedSection,
  SectionKind,
  SongLanguage,
  Take as GeneratedTake,
  TempoSegment as GeneratedTempoSegment,
} from '@/lib/backend/bindings';

export type { GridSource, OrphanedLyric, SectionKind, SongLanguage };

/** One constant-tempo stretch of a variable-tempo grid (plan S06b). */
export type TempoSegment = Omit<GeneratedTempoSegment, 'bpm' | 'startSec'> & {
  bpm: number;
  startSec: number;
};
export type ProjectMeta = GeneratedProjectMeta;

/** Reference to imported backing audio (non-null duration after boundary normalization). */
export type ProjectAudio = Omit<GeneratedProjectAudio, 'durationSec'> & {
  durationSec: number;
};

/** Musical beat grid (plan D09, populated from S05 onwards). */
export type Grid = Omit<
  GeneratedGrid,
  'bpm' | 'beatUnit' | 'firstDownbeatSec' | 'tempoSegments'
> & {
  bpm: number;
  beatUnit: 2 | 4 | 8;
  firstDownbeatSec: number;
  /** Tempo segments (S06b); empty = constant tempo at `bpm`. */
  tempoSegments: TempoSegment[];
};

/** Manual per-line timing override (S08). */
export type LineTiming = Omit<GeneratedLineTiming, 'startSec'> & {
  startSec: number;
};

/** Structural section of the song, coupled to bars and lyrics. */
export type Section = Omit<GeneratedSection, 'barsPerLine' | 'timing'> & {
  barsPerLine: 0.5 | 1 | 2;
  timing: LineTiming[];
};

/** Persisted loop range in project UI state (S09). */
export type ProjectLoop = Omit<GeneratedProjectLoop, 'startSec' | 'endSec'> & {
  startSec: number;
  endSec: number;
};

/** One scratch-track recording placed on the timeline (S13). */
export type Take = Omit<GeneratedTake, 'startSec' | 'durationSec' | 'volume'> & {
  startSec: number;
  durationSec: number;
  volume: number;
};

/** Optional persisted project UI state (S09, B20). */
export type ProjectUiState = Omit<GeneratedProjectUiState, 'loopRange' | 'key'> & {
  loopRange?: ProjectLoop;
  key?: Omit<GeneratedKeyEstimate, 'confidence'> & { confidence: number };
};

/**
 * Complete LWH project domain model (plan §2.3), derived from the Rust
 * definitions in `bindings.ts` with stricter TypeScript invariants.
 */
export type Project = Omit<
  GeneratedProject,
  'schemaVersion' | 'meta' | 'audio' | 'grid' | 'sections' | 'ui' | 'takes'
> & {
  schemaVersion: 1;
  meta: ProjectMeta;
  audio: ProjectAudio;
  grid: Grid | null;
  sections: Section[];
  /** Scratch takes (S13); empty for projects without recordings. */
  takes: Take[];
  ui?: ProjectUiState;
};

export interface NormalizedAudioImport {
  audio: ProjectAudio;
  metadata: {
    durationSec: number;
    sampleRate: number;
    channels: number;
    codec: string;
    bitDepth?: number;
    tags: {
      title?: string;
      artist?: string;
    };
  };
  peaks: GeneratedAudioImportResult['peaks'];
  longAudioWarning: boolean;
}

/** Creates an unsaved project from freshly imported audio (plan §2.3, S03). */
export function createProjectFromAudioImport(
  imported: NormalizedAudioImport,
  songLanguage: SongLanguage,
  now: Date = new Date(),
): Project {
  const iso = now.toISOString();
  const titleFromTag = imported.metadata.tags.title?.trim() ?? '';
  const titleFromFile = stripFileExtension(imported.audio.fileName).trim();
  const title =
    titleFromTag.length > 0
      ? titleFromTag
      : titleFromFile.length > 0
        ? titleFromFile
        : imported.audio.fileName;
  const artistTrimmed = imported.metadata.tags.artist?.trim() ?? '';
  const artist = artistTrimmed.length > 0 ? artistTrimmed : undefined;
  const id =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `proj-${String(now.getTime())}`;

  return {
    schemaVersion: 1,
    id,
    meta: {
      title,
      ...(artist ? { artist } : {}),
      songLanguage,
      keywords: [],
      createdAt: iso,
      modifiedAt: iso,
    },
    audio: imported.audio,
    grid: null,
    sections: [],
    notes: '',
    orphanedLyrics: [],
    takes: [],
  };
}

/**
 * Length of one bar in seconds for a grid.
 * `bpm` counts beat units (the meter's denominator beat, plan §2.3/D09):
 * `beatSec = 60 / bpm`, `barSec = beatsPerBar × beatSec`. (Corrected in S05:
 * the earlier formula treated `bpm` as quarter-notes per minute, which made
 * non-quarter meters like 6/8 halve/double incorrectly.)
 */
/**
 * Bar length for one tempo, mirroring Rust `bar_duration_for_bpm`:
 * `beatsPerBar` counts at least 1 and `bpm` is floored at 1e-9 (a NaN bpm
 * also lands on the floor, like Rust `f64::max`).
 */
export function barSecondsForBpm(beatsPerBar: number, bpm: number): number {
  const beats = Number.isFinite(beatsPerBar) && beatsPerBar > 1 ? beatsPerBar : 1;
  return beats * (60 / (bpm > 1e-9 ? bpm : 1e-9));
}

/**
 * Saturation bounds for bar/beat indices, mirroring Rust `i64` casts and
 * saturating arithmetic (`bar_index_at_sec`, `bar_position_*`): a JS number
 * is not bounded by `i64`, so out-of-range indices saturate at ±2^63
 * (`i64::MIN as f64` is exactly -2^63; `i64::MAX as f64` rounds to 2^63).
 * NaN maps to 0, like Rust's `NaN as i64 == 0`. Finite indices inside the
 * `i64` range pass through unchanged.
 */
export const BAR_INDEX_MAX = 2 ** 63;
export const BAR_INDEX_MIN = -(2 ** 63);

/** Saturates a bar/beat index into the Rust `i64` range (NaN → 0). */
export function saturateBarIndex(barIndex: number): number {
  return Number.isNaN(barIndex) ? 0 : Math.min(BAR_INDEX_MAX, Math.max(BAR_INDEX_MIN, barIndex));
}

export function barSeconds(grid: Pick<Grid, 'bpm' | 'beatsPerBar' | 'beatUnit'>): number {
  return barSecondsForBpm(grid.beatsPerBar, grid.bpm);
}

/** Effective tempo segments (a synthetic constant segment when empty, S06b). */
export function tempoSegmentsOf(grid: Grid): TempoSegment[] {
  if (grid.tempoSegments.length > 0) return grid.tempoSegments;
  return [{ startBar: 0, bpm: grid.bpm, startSec: grid.firstDownbeatSec }];
}

/** Segment governing 0-based `barIndex` (greatest `startBar` ≤ bar). */
export function tempoSegmentAtBar(grid: Grid, barIndex: number): TempoSegment {
  const bar = Math.max(0, barIndex);
  let best = tempoSegmentsOf(grid).at(0) ?? {
    startBar: 0,
    bpm: grid.bpm,
    startSec: grid.firstDownbeatSec,
  };
  for (const seg of tempoSegmentsOf(grid)) {
    if (seg.startBar <= bar) best = seg;
  }
  return best;
}

/** Bar length in seconds of 0-based `barIndex` under the tempo map (S06b). */
export function barSecondsAt(grid: Grid, barIndex: number): number {
  const seg = tempoSegmentAtBar(grid, barIndex);
  return barSecondsForBpm(grid.beatsPerBar, seg.bpm);
}

/**
 * Start time of bar `barIndex` (0-based, may be negative) in seconds.
 * Piecewise under a tempo map (S06b); negative bars extrapolate segment 0.
 */
export function barStartSec(grid: Grid, barIndex: number): number {
  // Rust takes an `i64` bar here; saturating the JS number to the same
  // range keeps extrapolation finite instead of overflowing to ±Infinity
  // (and maps a NaN index to bar 0, like Rust's float-to-int cast).
  const bar = saturateBarIndex(barIndex);
  if (bar < 0) {
    const seg = tempoSegmentAtBar(grid, 0);
    return seg.startSec + bar * barSecondsAt(grid, 0);
  }
  const seg = tempoSegmentAtBar(grid, bar);
  return seg.startSec + (bar - seg.startBar) * barSecondsAt(grid, bar);
}
