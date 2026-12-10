import { describe, expect, it } from 'vitest';
import type { SongLanguage } from '@/lib/backend/bindings';
import cases from '../../../crates/lwh-core/tests/fixtures/syllables.json';
import {
  analyzeLineHeuristic,
  countWordSyllables,
  lineSyllables,
  tokenizeWords,
} from './heuristic-syllables';

describe('heuristic syllables (TS port of lwh_core::phonetics::heuristic)', () => {
  it('matches the shared fixture used by the Rust tests', () => {
    const failures = (cases as { lang: SongLanguage; word: string; syllables: number }[])
      .map((c) => ({ ...c, got: countWordSyllables(c.lang, c.word) }))
      .filter((c) => c.got !== c.syllables)
      .map((c) => `${c.word} (${String(c.got)} ≠ ${String(c.syllables)})`);
    expect(failures).toEqual([]);
  });

  it('tokenizes like Rust: UTF-16 offsets, inner apostrophes only', () => {
    const line = "Hab's 😀 Über-Mut, don't stop (yeah)";
    const tokens = tokenizeWords(line);
    expect(tokens.map((t) => t.text)).toEqual(["Hab's", 'Über', 'Mut', "don't", 'stop', 'yeah']);
    expect(tokens[1]).toMatchObject({ start: 9, end: 13 });
    expect(tokenizeWords("'cause rollin' in").map((t) => t.text)).toEqual([
      'cause',
      'rollin',
      'in',
    ]);
  });

  it('sums words per line', () => {
    expect(analyzeLineHeuristic('de', 'Neonlicht im Regen')).toEqual({
      syllables: 6,
      words: [
        { start: 0, end: 9, syllables: 3, adlib: false },
        { start: 10, end: 12, syllables: 1, adlib: false },
        { start: 13, end: 18, syllables: 2, adlib: false },
      ],
    });
    expect(analyzeLineHeuristic('en', '').syllables).toBe(0);
    expect(countWordSyllables('en', '24')).toBe(2);
  });

  it('marks ad-libs in parentheses and can leave them out of the count', () => {
    const line = analyzeLineHeuristic('en', 'I go 😀 (yeah, yeah) home');
    expect(line.words.map((w) => w.adlib)).toEqual([false, false, true, true, false]);
    expect(lineSyllables(line, true)).toBe(5);
    expect(lineSyllables(line, false)).toBe(3);
  });
});
