import { barPositionAt, barPositionSec, lyricLines } from '@/lib/editor/line-timing';
import { barStartSec, type Grid, type LineTiming, type Section } from '@/lib/project/types';

/**
 * Timing engine of the karaoke preview, the stage window and tap-to-sync
 * (plan S08). Pure functions over the grid and the sections:
 *
 * - every line starts at its timing override or at its bar position
 *   (`barsPerLine`, piecewise over tempo maps) and lasts its bars, but never
 *   into the next line or past the section end;
 * - starts never run backwards (a line can at most collapse to zero length
 *   behind an override), so times are monotonic without overlaps;
 * - lines past the section end („+2 Takte über Sektionsende“) are not timed,
 *   unless an override places them inside the section;
 * - word timings split a line proportionally to the syllables of its words.
 */

/** One timed lyric line (or rest bar) of the song. */
export interface TimedLine {
  /** Stable key `sectionId:line`. */
  key: string;
  sectionId: string;
  /** Position of the section in the song. */
  sectionIndex: number;
  /** 0-based line within the section. */
  line: number;
  text: string;
  startSec: number;
  endSec: number;
  /** Empty line = rest bar. */
  rest: boolean;
  /** Bars the line covers on the grid (`barsPerLine`). */
  bars: number;
  /** Start comes from a timing override (tap-to-sync / fine tuning). */
  override: boolean;
}

/** All timed lines in song order plus their start times for binary search. */
export interface TimingMap {
  lines: readonly TimedLine[];
  starts: Float64Array;
}

const EMPTY_MAP: TimingMap = { lines: [], starts: new Float64Array(0) };

/** Start and end time of a section on the grid. */
export function sectionSpanSec(
  grid: Grid,
  section: Pick<Section, 'startBar' | 'barCount'>,
): { startSec: number; endSec: number } {
  return {
    startSec: barStartSec(grid, section.startBar),
    endSec: barStartSec(grid, section.startBar + section.barCount),
  };
}

/** Clamps a line start into its section (§2.3: overrides lie inside their section). */
export function clampIntoSection(
  grid: Grid,
  section: Pick<Section, 'startBar' | 'barCount'>,
  sec: number,
): number {
  const { startSec, endSec } = sectionSpanSec(grid, section);
  // A start exactly on the section end would begin the next section.
  return Math.min(Math.max(sec, startSec), Math.max(startSec, endSec - 0.001));
}

/** Timed lines of one section (song order, monotonic). */
export function sectionTimedLines(grid: Grid, section: Section, sectionIndex = 0): TimedLine[] {
  if (section.lyrics === '' || !Number.isFinite(grid.bpm) || grid.bpm <= 0) return [];
  const { startSec: sectionStart, endSec: sectionEnd } = sectionSpanSec(grid, section);
  const overrides = new Map(section.timing.map((t) => [t.line, t.startSec]));
  const texts = lyricLines(section.lyrics);
  const result: TimedLine[] = [];
  let previous = sectionStart;
  texts.forEach((text, line) => {
    const override = overrides.get(line);
    const inside = line * section.barsPerLine < section.barCount - 1e-9;
    if (override === undefined && !inside) return;
    const raw =
      override !== undefined
        ? clampIntoSection(grid, section, override)
        : barPositionSec(grid, section.startBar + line * section.barsPerLine);
    const startSec = Math.min(Math.max(raw, previous), sectionEnd);
    previous = startSec;
    result.push({
      key: `${section.id}:${String(line)}`,
      sectionId: section.id,
      sectionIndex,
      line,
      text,
      startSec,
      endSec: sectionEnd,
      rest: text.trim() === '',
      bars: section.barsPerLine,
      override: override !== undefined,
    });
  });
  // A line lasts its bars (`barsPerLine`), but never into the next line or
  // past the section end: free bars after the last line are silence.
  result.forEach((current, i) => {
    const ownEnd = barPositionSec(grid, barPositionAt(grid, current.startSec) + current.bars);
    const nextStart = result[i + 1]?.startSec ?? sectionEnd;
    current.endSec = Math.max(current.startSec, Math.min(ownEnd, nextStart, sectionEnd));
  });
  return result;
}

/** Builds the timing map of a song (`null` grid → no timing). */
export function buildTimingMap(grid: Grid | null, sections: readonly Section[]): TimingMap {
  if (!grid || !Number.isFinite(grid.bpm) || grid.bpm <= 0) return EMPTY_MAP;
  const lines = sections.flatMap((section, index) => sectionTimedLines(grid, section, index));
  return { lines, starts: Float64Array.from(lines, (l) => l.startSec) };
}

const mapCache = new WeakMap<readonly Section[], { grid: Grid | null; map: TimingMap }>();

/** {@link buildTimingMap}, cached per sections array and grid (cheap per frame). */
export function timingMapFor(project: {
  grid: Grid | null;
  sections: readonly Section[];
}): TimingMap {
  const cached = mapCache.get(project.sections);
  if (cached?.grid === project.grid) return cached.map;
  const map = buildTimingMap(project.grid, project.sections);
  mapCache.set(project.sections, { grid: project.grid, map });
  return map;
}

/** Index of the last line starting at or before `sec` (`-1` before the first). */
export function lineIndexAtOrBefore(map: TimingMap, sec: number): number {
  let lo = 0;
  let hi = map.starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((map.starts[mid] ?? Infinity) <= sec + 1e-9) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Index of the line being sung at `sec`, or `-1` (pre-roll, gaps, after the lyrics). */
export function activeLineIndex(map: TimingMap, sec: number): number {
  // Equal starts: the search lands on the last of them, so lines collapsed to
  // zero length behind an override are never active.
  const index = lineIndexAtOrBefore(map, sec);
  const line = map.lines[index];
  return line && sec < line.endSec ? index : -1;
}

/** The line being sung at `sec` as `{ sectionId, line }` (editor gutter, S07). */
export function activeLineAtSec(
  project: { grid: Grid | null; sections: readonly Section[] },
  sec: number,
): { sectionId: string; line: number } | null {
  const map = timingMapFor(project);
  const line = map.lines[activeLineIndex(map, sec)];
  return line ? { sectionId: line.sectionId, line: line.line } : null;
}

/** Word ranges of a line (UTF-16 offsets) with their syllable count. */
export interface WordSpan {
  start: number;
  end: number;
  syllables: number;
}

/** A word with its share of the line's time. */
export interface TimedWord extends WordSpan {
  startSec: number;
  endSec: number;
}

/**
 * Splits a line's time across its words in proportion to their syllables;
 * the words fill the line exactly (first starts at the line start, last ends
 * at the line end). Words without syllables count as one.
 */
export function wordTimings(
  line: Pick<TimedLine, 'startSec' | 'endSec'>,
  words: readonly WordSpan[],
): TimedWord[] {
  if (words.length === 0) return [];
  const weights = words.map((w) => Math.max(1, w.syllables));
  const total = weights.reduce((sum, w) => sum + w, 0);
  const duration = Math.max(0, line.endSec - line.startSec);
  let acc = 0;
  return words.map((word, i) => {
    const startSec = line.startSec + (duration * acc) / total;
    acc += weights[i] ?? 1;
    const endSec = i === words.length - 1 ? line.endSec : line.startSec + (duration * acc) / total;
    return { ...word, startSec, endSec };
  });
}

/** Progress (0…1) of a word at `sec`. */
export function wordProgress(word: Pick<TimedWord, 'startSec' | 'endSec'>, sec: number): number {
  if (sec <= word.startSec) return 0;
  if (sec >= word.endSec) return 1;
  return (sec - word.startSec) / (word.endSec - word.startSec);
}

/**
 * Sets (or replaces) the start override of `line`, clamped into the section,
 * and drops overrides that would now run backwards: later lines starting at
 * or before it and earlier lines starting after it (tap-to-sync, S08).
 */
export function withLineOverride(
  grid: Grid,
  section: Section,
  line: number,
  sec: number,
): LineTiming[] {
  const startSec = clampIntoSection(grid, section, sec);
  const kept = section.timing.filter(
    (t) =>
      t.line !== line &&
      !(t.line > line && t.startSec <= startSec) &&
      !(t.line < line && t.startSec >= startSec),
  );
  return [...kept, { line, startSec }].sort((a, b) => a.line - b.line);
}

/** Start of line `line` moved by `sixteenths` sixteenth bars (gutter fine tuning). */
export function nudgedLineStart(grid: Grid, startSec: number, sixteenths: number): number {
  return barPositionSec(grid, Math.max(0, barPositionAt(grid, startSec) + sixteenths / 16));
}
