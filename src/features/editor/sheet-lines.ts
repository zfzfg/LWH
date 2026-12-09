import type { Section } from '@/lib/project/types';

export interface SheetLine {
  /** 0-based line index within the section. */
  index: number;
  text: string;
  /** 1-based bar number shown in the gutter (plan D13). */
  bar: number;
  /** Empty line = rest bar. */
  rest: boolean;
}

/**
 * Lines of a section with their bar numbers: one line per `barsPerLine` bars
 * (½ → two lines share a bar). Bars count from 1 for display.
 */
export function sheetLines(section: Section): SheetLine[] {
  if (section.lyrics === '') return [];
  return section.lyrics.split('\n').map((text, index) => ({
    index,
    text,
    bar: section.startBar + Math.floor(index * section.barsPerLine) + 1,
    rest: text.trim() === '',
  }));
}
