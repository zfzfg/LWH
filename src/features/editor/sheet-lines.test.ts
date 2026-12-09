import { describe, expect, it } from 'vitest';
import type { Section } from '@/lib/project/types';
import { sheetLines } from './sheet-lines';

const section = (lyrics: string, barsPerLine: Section['barsPerLine'] = 1): Section => ({
  id: 's',
  kind: 'verse',
  name: 'Strophe 1',
  startBar: 8,
  barCount: 16,
  barsPerLine,
  lyrics,
  timing: [],
});

describe('sheetLines', () => {
  it('numbers one line per bar from the section start (1-based)', () => {
    const lines = sheetLines(section('a\nb\n\nc'));
    expect(lines.map((l) => l.bar)).toEqual([9, 10, 11, 12]);
    expect(lines[2]?.rest).toBe(true);
  });

  it('handles half and double bars per line', () => {
    expect(sheetLines(section('a\nb\nc\nd', 0.5)).map((l) => l.bar)).toEqual([9, 9, 10, 10]);
    expect(sheetLines(section('a\nb', 2)).map((l) => l.bar)).toEqual([9, 11]);
  });

  it('returns nothing for an empty section', () => {
    expect(sheetLines(section(''))).toEqual([]);
  });
});
