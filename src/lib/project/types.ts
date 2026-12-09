/**
 * Domain model of a project (plan §2.3). Hand-written for the shell and the
 * browser demo; S03/S09 replace these with types generated from the Rust schema
 * (D14) – keep the field names identical.
 */
export type SongLanguage = 'de' | 'en';
export type SectionKind = 'intro' | 'verse' | 'preChorus' | 'hook' | 'bridge' | 'drop' | 'outro';

export interface ProjectMeta {
  title: string;
  artist?: string;
  songLanguage: SongLanguage;
  mood?: string;
  theme?: string;
  keywords: string[];
  createdAt: string;
  modifiedAt: string;
}

export interface ProjectAudio {
  path: string;
  relativePath?: string;
  fileName: string;
  hash: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
}

export interface Grid {
  bpm: number;
  beatsPerBar: number;
  beatUnit: 2 | 4 | 8;
  firstDownbeatSec: number;
  source: 'analysis' | 'manual';
  locked: boolean;
}

export interface Section {
  id: string;
  kind: SectionKind;
  name: string;
  /** 0-based; the UI shows "Bar 1". */
  startBar: number;
  barCount: number;
  barsPerLine: 0.5 | 1 | 2;
  lyrics: string;
  timing: { line: number; startSec: number }[];
}

export interface Project {
  schemaVersion: 1;
  id: string;
  meta: ProjectMeta;
  audio: ProjectAudio;
  grid: Grid | null;
  sections: Section[];
  notes: string;
  orphanedLyrics: { fromSectionName: string; text: string; removedAt: string }[];
}

/** Seconds per bar of a grid (plan §2.3). */
export function barSeconds(grid: Grid): number {
  return (grid.beatsPerBar * 60) / grid.bpm;
}

/** Start time of a bar (0-based) in seconds. */
export function barStartSec(grid: Grid, bar: number): number {
  return grid.firstDownbeatSec + bar * barSeconds(grid);
}
