import { describe, expect, it } from 'vitest';
import { findMatches, matchesIn, nextMatchIndex, replaceAllIn } from './find';

const plain = { caseSensitive: false, wholeWord: false };

describe('find', () => {
  it('matches case-insensitively by default and literally (no regex syntax)', () => {
    expect(matchesIn('Nacht und nacht.', 'nacht', plain)).toEqual([
      [0, 5],
      [10, 15],
    ]);
    expect(matchesIn('a.b axb', 'a.b', plain)).toEqual([[0, 3]]);
    expect(matchesIn('Nacht nacht', 'nacht', { ...plain, caseSensitive: true })).toEqual([[6, 11]]);
    expect(matchesIn('anything', '', plain)).toEqual([]);
  });

  it('whole words respect umlauts and digits', () => {
    expect(
      matchesIn('Licht Nachtlicht Lichter licht', 'licht', { ...plain, wholeWord: true }),
    ).toEqual([
      [0, 5],
      [25, 30],
    ]);
    expect(matchesIn('über Überall', 'über', { ...plain, wholeWord: true })).toEqual([[0, 4]]);
  });

  it('whole words treat underscore as a word character', () => {
    expect(
      matchesIn('xlicht licht_x _licht licht', 'licht', { ...plain, wholeWord: true }),
    ).toEqual([[22, 27]]);
  });

  it('whole words treat combining marks as word characters', () => {
    // 'cafe' followed by a combining acute belongs to a longer word.
    expect(matchesIn('caféx cafe', 'cafe', { ...plain, wholeWord: true })).toEqual([[7, 11]]);
  });

  it('finds across sections in song order', () => {
    const sections = [
      { id: 'a', lyrics: 'Regen\nRegen' },
      { id: 'b', lyrics: 'kein regen' },
    ];
    expect(findMatches(sections, 'regen', plain)).toEqual([
      { sectionId: 'a', from: 0, to: 5 },
      { sectionId: 'a', from: 6, to: 11 },
      { sectionId: 'b', from: 5, to: 10 },
    ]);
  });

  it('replaces literally, even with $ patterns in the replacement', () => {
    expect(replaceAllIn('Geld Geld', 'geld', '$& $1', plain)).toEqual({
      text: '$& $1 $& $1',
      count: 2,
    });
    expect(replaceAllIn('abc', 'x', 'y', plain)).toEqual({ text: 'abc', count: 0 });
  });

  it('picks the next/previous match from a cursor, wrapping around', () => {
    const matches = [
      { sectionId: 'a', from: 0, to: 2 },
      { sectionId: 'b', from: 4, to: 6 },
      { sectionId: 'b', from: 10, to: 12 },
    ];
    const order = ['a', 'b'];
    expect(nextMatchIndex(matches, order, null, 0)).toBe(0);
    expect(nextMatchIndex(matches, order, 'b', 5)).toBe(2);
    expect(nextMatchIndex(matches, order, 'b', 11)).toBe(0); // wraps
    expect(nextMatchIndex(matches, order, 'b', 5, true)).toBe(0);
    expect(nextMatchIndex(matches, order, 'a', 0, true)).toBe(2); // wraps
    expect(nextMatchIndex([], order, 'a', 0)).toBe(-1);
  });
});
