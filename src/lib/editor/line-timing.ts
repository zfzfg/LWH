import { barIndexAtSec } from '@/lib/grid/grid-math';
import {
  barStartSec,
  saturateBarIndex,
  type Grid,
  type Project,
  type Section,
} from '@/lib/project/types';
import { activeLineAtSec } from '@/lib/timing/timing-engine';

/**
 * Line ↔ bar ↔ time for the lyrics editor (plan D13, S07): one line covers
 * `barsPerLine` bars (½ · 1 · 2), an empty line is a rest bar, lines past the
 * section's bars overflow. All times go through the piecewise grid helpers
 * (tempo maps, S06b) – never a constant bar length.
 */

/** Lines of a lyrics string; an empty text still has one (empty) line, like the editor. */
export function lyricLines(lyrics: string): string[] {
  return lyrics.split('\n');
}

/** Number of lines that occupy bars (`''` occupies none). */
export function occupiedLineCount(lyrics: string): number {
  return lyrics === '' ? 0 : lyricLines(lyrics).length;
}

/** Gutter information of one line. */
export interface LineSlot {
  /** 0-based line index within the section. */
  index: number;
  /** 0-based absolute start bar (fractional for ½ bar per line). */
  startBar: number;
  /** Gutter label: „9“, „9½“ (second half of bar 9) or „9–10“. */
  label: string;
  /** Empty line = rest bar (never for a completely empty section). */
  rest: boolean;
  /** Bars beyond the section end (`0` = inside the section). */
  overflowBars: number;
}

function barLabel(bar0: number, barsPerLine: number): string {
  const whole = Math.floor(bar0 + 1e-9);
  const number = whole + 1;
  if (barsPerLine === 0.5) return bar0 - whole > 0.25 ? `${String(number)}½` : String(number);
  if (barsPerLine === 2) return `${String(number)}–${String(number + 1)}`;
  return String(number);
}

/** Slot of line `index` in `section` (pure; `lineCount` decides overflow only). */
export function lineSlot(
  section: Pick<Section, 'startBar' | 'barCount' | 'barsPerLine'>,
  index: number,
  text: string,
  documentEmpty = false,
): LineSlot {
  const relative = index * section.barsPerLine;
  const startBar = section.startBar + relative;
  const overflowBars =
    relative >= section.barCount - 1e-9 ? Math.floor(relative - section.barCount + 1e-9) + 1 : 0;
  return {
    index,
    startBar,
    label: barLabel(startBar, section.barsPerLine),
    rest: !documentEmpty && text.trim() === '',
    overflowBars,
  };
}

/** Slots for all lines of a section. */
export function sectionLineSlots(section: Section, lyrics: string = section.lyrics): LineSlot[] {
  const lines = lyricLines(lyrics);
  return lines.map((text, index) => lineSlot(section, index, text, lyrics === ''));
}

/** Bars used by the lines and what is left over or overflowing. */
export interface SectionCoverage {
  usedBars: number;
  /** Bars after the last line inside the section. */
  freeBars: number;
  /** Bars covered by lines beyond the section end. */
  overflowBars: number;
}

export function sectionCoverage(
  section: Pick<Section, 'barCount' | 'barsPerLine'>,
  lyrics: string,
): SectionCoverage {
  const usedBars = occupiedLineCount(lyrics) * section.barsPerLine;
  return {
    usedBars,
    freeBars: Math.max(0, section.barCount - usedBars),
    overflowBars: Math.max(0, usedBars - section.barCount),
  };
}

/** Time of a fractional 0-based bar position (piecewise within the bar). */
export function barPositionSec(grid: Grid, bar: number): number {
  // Saturate like Rust's `bar.floor() as i64`: ±Inf bars land on the
  // saturated ±2^63 bar, whose zero span returns its start. A NaN bar
  // casts to 0 in Rust but then propagates NaN through the fraction
  // (`timing.rs`); here the `!(fraction > 0)` guard returns bar 0's start
  // instead, so no NaN result escapes. Finite bars are unchanged.
  const whole = saturateBarIndex(Math.floor(bar));
  const start = barStartSec(grid, whole);
  const fraction = bar - whole;
  if (!(fraction > 0)) return start;
  const span = barStartSec(grid, whole + 1) - start;
  return span > 0 ? start + fraction * span : start;
}

/** Fractional 0-based bar position of `sec` (inverse of {@link barPositionSec}). */
export function barPositionAt(grid: Grid, sec: number): number {
  const bar = barIndexAtSec(grid, sec);
  const start = barStartSec(grid, bar);
  const span = barStartSec(grid, bar + 1) - start;
  // Rust returns the saturated bar for ±Inf sec (zero span there); a NaN
  // sec propagates NaN in Rust, while TS returns the saturated bar itself
  // (the first segment's start bar for NaN, see barIndexAtSec).
  if (!(span > 0) || !Number.isFinite(sec)) return bar;
  const position = bar + (sec - start) / span;
  return Number.isNaN(position) ? bar : saturateBarIndex(position);
}

/** Start of line `index`: a timing override (S08) wins over the grid position. */
export function lineStartSec(grid: Grid, section: Section, index: number): number {
  const override = section.timing.find((t) => t.line === index);
  if (override) return override.startSec;
  return barPositionSec(grid, section.startBar + index * section.barsPerLine);
}

/**
 * The line being played at `sec`, if any (`null` in the pre-roll or past the
 * lyrics). Delegates to the S08 timing engine (binary search over a cached
 * timing map), so the editor gutter, the preview and the stage agree.
 */
export function activeLineAt(
  project: Pick<Project, 'grid' | 'sections'>,
  sec: number,
): { sectionId: string; line: number } | null {
  return activeLineAtSec(project, sec);
}
