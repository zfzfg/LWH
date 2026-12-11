import type { Section } from '@/lib/project/types';
import type { TimingMap, WordSpan } from '@/lib/timing/timing-engine';

/**
 * What the karaoke preview and the stage window show (S08): sung lines and
 * pauses. Consecutive rest bars of a section merge into one pause
 * („· · ·  Pause · 2 Takte“).
 */
export interface KaraokeItem {
  kind: 'line' | 'pause';
  key: string;
  sectionId: string;
  /** Section line index of a sung line (`-1` for pauses). */
  line: number;
  text: string;
  startSec: number;
  endSec: number;
  /** Bars of a pause. */
  bars: number;
}

export function buildKaraokeItems(map: TimingMap): KaraokeItem[] {
  const items: KaraokeItem[] = [];
  for (const line of map.lines) {
    const last = items[items.length - 1];
    if (line.rest) {
      if (last?.kind === 'pause' && last.sectionId === line.sectionId) {
        last.endSec = Math.max(last.endSec, line.endSec);
        last.bars += line.bars;
        continue;
      }
      items.push({
        kind: 'pause',
        key: line.key,
        sectionId: line.sectionId,
        line: -1,
        text: '',
        startSec: line.startSec,
        endSec: line.endSec,
        bars: line.bars,
      });
      continue;
    }
    // Lines collapsed to zero length behind an override are never sung.
    if (line.endSec <= line.startSec) continue;
    items.push({
      kind: 'line',
      key: line.key,
      sectionId: line.sectionId,
      line: line.line,
      text: line.text,
      startSec: line.startSec,
      endSec: line.endSec,
      bars: line.bars,
    });
  }
  return items;
}

/** Index of the last item starting at or before `sec` (`-1` before the first). */
function lastStartedIndex(items: readonly KaraokeItem[], sec: number): number {
  let lo = 0;
  let hi = items.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((items[mid]?.startSec ?? Infinity) <= sec + 1e-9) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * Where the karaoke stands at `sec`: the `current` item (sung right now, or
 * `-1`) and the `focus` item the view centres – the current one, otherwise
 * the next upcoming one (pre-roll, between sections), otherwise the last.
 */
export function karaokeFocusAt(
  items: readonly KaraokeItem[],
  sec: number,
): { current: number; focus: number } {
  const started = lastStartedIndex(items, sec);
  const item = items[started];
  const current = item && sec < item.endSec ? started : -1;
  if (current >= 0) return { current, focus: current };
  const upcoming = started + 1 < items.length ? started + 1 : items.length - 1;
  return { current: -1, focus: upcoming };
}

/** Wipe segments per item key (lines only), from a word-span lookup. */
export function segmentsForItems(
  items: readonly KaraokeItem[],
  wordsOf: (text: string) => readonly WordSpan[],
): Map<string, WipeSegment[]> {
  return new Map(
    items.map((item) => [
      item.key,
      item.kind === 'line' ? wipeSegments(item.text, wordsOf(item.text)) : [],
    ]),
  );
}

/** The section at a bar (sections partition the song, D10). */
export function sectionAtBar(sections: readonly Section[], bar: number): Section | null {
  return sections.find((s) => bar >= s.startBar && bar < s.startBar + s.barCount) ?? null;
}

/**
 * Text pieces of a line for the word wipe: piece `k` runs from word `k` to
 * word `k + 1`, so spaces and punctuation travel with their word and the
 * pieces concatenate to the full line.
 */
export interface WipeSegment extends WordSpan {
  text: string;
}

export function wipeSegments(text: string, words: readonly WordSpan[]): WipeSegment[] {
  const valid = words.filter((w) => w.end > w.start && w.start >= 0 && w.end <= text.length);
  if (valid.length === 0) {
    return text === '' ? [] : [{ start: 0, end: text.length, syllables: 1, text }];
  }
  return valid.map((word, k) => {
    const from = k === 0 ? 0 : word.start;
    const to = valid[k + 1]?.start ?? text.length;
    return {
      start: word.start,
      end: word.end,
      syllables: word.syllables,
      text: text.slice(from, to),
    };
  });
}
