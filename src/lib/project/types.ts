import { stripFileExtension } from '@/lib/audio/formats';
import type {
  AudioImportResult_Serialize as GeneratedAudioImportResult,
  Grid as GeneratedGrid,
  GridSource,
  LineTiming as GeneratedLineTiming,
  OrphanedLyric,
  Project_Serialize as GeneratedProject,
  ProjectAudio_Serialize as GeneratedProjectAudio,
  ProjectMeta_Serialize as GeneratedProjectMeta,
  Section as GeneratedSection,
  SectionKind,
  SongLanguage,
} from '@/lib/backend/bindings';

export type { GridSource, OrphanedLyric, SectionKind, SongLanguage };
export type ProjectMeta = GeneratedProjectMeta;

/** Reference to imported backing audio (non-null duration after boundary normalization). */
export type ProjectAudio = Omit<GeneratedProjectAudio, 'durationSec'> & {
  durationSec: number;
};

/** Musical beat grid (plan D09, populated from S05 onwards). */
export type Grid = Omit<GeneratedGrid, 'bpm' | 'beatUnit' | 'firstDownbeatSec'> & {
  bpm: number;
  beatUnit: 2 | 4 | 8;
  firstDownbeatSec: number;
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

/**
 * Complete LWH project domain model (plan §2.3), derived from the Rust
 * definitions in `bindings.ts` with stricter TypeScript invariants.
 */
export type Project = Omit<
  GeneratedProject,
  'schemaVersion' | 'meta' | 'audio' | 'grid' | 'sections'
> & {
  schemaVersion: 1;
  meta: ProjectMeta;
  audio: ProjectAudio;
  grid: Grid | null;
  sections: Section[];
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
  };
}

/**
 * Length of one bar in seconds for a grid.
 * `bpm` counts beat units (the meter's denominator beat, plan §2.3/D09):
 * `beatSec = 60 / bpm`, `barSec = beatsPerBar × beatSec`. (Corrected in S05:
 * the earlier formula treated `bpm` as quarter-notes per minute, which made
 * non-quarter meters like 6/8 halve/double incorrectly.)
 */
export function barSeconds(grid: Pick<Grid, 'bpm' | 'beatsPerBar' | 'beatUnit'>): number {
  return grid.beatsPerBar * (60 / grid.bpm);
}

/** Start time of bar `barIndex` (0-based) in seconds. */
export function barStartSec(grid: Grid, barIndex: number): number {
  return grid.firstDownbeatSec + barIndex * barSeconds(grid);
}
