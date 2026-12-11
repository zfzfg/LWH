import fc from 'fast-check';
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

  it('keeps words with vowel signs together like Rust (Alphabetic property)', () => {
    // Regression: Rust `is_alphanumeric`/`is_alphabetic` cover vowel signs and
    // letter numbers; `\p{L}` split these words and inflated the count.
    const arabic = '\u0645\u064e\u0631\u0652\u062d\u064e\u0628\u064e\u0627';
    expect(tokenizeWords(arabic).map((t) => t.text)).toEqual([arabic]);
    expect(analyzeLineHeuristic('en', arabic).syllables).toBe(1);
    const hebrew = '\u05e9\u05b8\u05c1\u05dc\u05d5\u05b9\u05bd\u05dd';
    expect(tokenizeWords(hebrew).map((t) => t.text)).toEqual([hebrew]);
    // The virama (U+094D) is not Alphabetic, so Rust splits before it too.
    const hindi = '\u0928\u092e\u0938\u094d\u0924\u0947 \u0926\u0941\u0928\u093f\u092f\u093e';
    expect(tokenizeWords(hindi).map((t) => t.text)).toEqual([
      '\u0928\u092e\u0938',
      '\u0924\u0947',
      '\u0926\u0941\u0928\u093f\u092f\u093e',
    ]);
    expect(analyzeLineHeuristic('en', hindi).syllables).toBe(3);
    expect(tokenizeWords('\u05b8 x').map((t) => t.text)).toEqual(['\u05b8', 'x']);
    expect(countWordSyllables('en', '\u05b8')).toBe(1);
    expect(countWordSyllables('de', '\u216b\u00b2')).toBe(1);
  });

  it('keeps NFD words together like Rust (combining marks continue a word)', () => {
    // Mirrors the Rust fix in night/core-edge (is_combining_mark ranges).
    const nfd = 're\u0301sume\u0301';
    expect(tokenizeWords(nfd).map((t) => t.text)).toEqual([nfd]);
    expect(countWordSyllables('en', nfd)).toBe(countWordSyllables('en', 'resume'));
    expect(tokenizeWords('\u0301abc').map((t) => t.text)).toEqual(['abc']);
    expect(tokenizeWords('cafe\u0301 x').map((t) => t.text)).toEqual(['cafe\u0301', 'x']);
  });

  it('keeps emoji as separators and CJK words as single tokens', () => {
    expect(tokenizeWords('\u{1f600} \u4f60\u597d\u4e16\u754c').map((t) => t.text)).toEqual([
      '\u4f60\u597d\u4e16\u754c',
    ]);
    expect(analyzeLineHeuristic('en', '\u4f60\u597d\u4e16\u754c').syllables).toBe(1);
    expect(
      tokenizeWords('\u{1f468}\u200d\u{1f469}\u200d\u{1f467} family').map((t) => t.text),
    ).toEqual(['family']);
  });

  it('property: tokens slice the line and syllables sum up', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 48 }),
        fc.constantFrom<SongLanguage>('de', 'en'),
        (line, language) => {
          const tokens = tokenizeWords(line);
          let prevEnd = 0;
          for (const token of tokens) {
            expect(token.text.length).toBeGreaterThan(0);
            expect(token.start).toBeGreaterThanOrEqual(prevEnd);
            expect(line.slice(token.start, token.end)).toBe(token.text);
            prevEnd = token.end;
          }
          const analyzed = analyzeLineHeuristic(language, line);
          expect(analyzed.words).toHaveLength(tokens.length);
          expect(analyzed.syllables).toBe(analyzed.words.reduce((sum, w) => sum + w.syllables, 0));
          analyzed.words.forEach((word, i) => {
            expect(word.start).toBe(tokens[i]?.start);
            const text = tokens[i]?.text ?? '';
            if (/[\p{Alphabetic}0-9]/u.test(text)) {
              expect(word.syllables).toBeGreaterThanOrEqual(1);
            } else {
              expect(word.syllables).toBe(0);
            }
          });
        },
      ),
      { numRuns: 200 },
    );
  });

  it('marks ad-libs in parentheses and can leave them out of the count', () => {
    const line = analyzeLineHeuristic('en', 'I go 😀 (yeah, yeah) home');
    expect(line.words.map((w) => w.adlib)).toEqual([false, false, true, true, false]);
    expect(lineSyllables(line, true)).toBe(5);
    expect(lineSyllables(line, false)).toBe(3);
  });
});
