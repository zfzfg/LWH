import fc from 'fast-check';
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

describe('find edge cases', () => {
  it('treats regex-like queries literally everywhere', () => {
    expect(matchesIn('a+b aaab', 'a+b', plain)).toEqual([[0, 3]]);
    expect(matchesIn('a{2} aa', 'a{2}', plain)).toEqual([[0, 4]]);
    expect(matchesIn('x\\dy \\d', '\\d', plain)).toEqual([
      [1, 3],
      [5, 7],
    ]);
    expect(matchesIn('a[b (c)', '[', plain)).toEqual([[1, 2]]);
    expect(matchesIn('a[b (c)', '(', plain)).toEqual([[4, 5]]);
    expect(matchesIn('a\\b \\', '\\', plain)).toEqual([
      [1, 2],
      [4, 5],
    ]);
    expect(matchesIn('cost $5 ($)', '$', plain)).toEqual([
      [5, 6],
      [9, 10],
    ]);
    expect(matchesIn('x (?<name> y', '(?<name>', plain)).toEqual([[2, 10]]);
    expect(matchesIn('a+b aab', 'a+b', { ...plain, wholeWord: true })).toEqual([[0, 3]]);
    expect(replaceAllIn('a+b a+b', 'a+b', 'x', plain)).toEqual({ text: 'x x', count: 2 });
  });

  it('whole words match at line start and end and respect digits', () => {
    expect(matchesIn('licht\nnacht licht\nlichtx', 'licht', { ...plain, wholeWord: true })).toEqual(
      [
        [0, 5],
        [12, 17],
      ],
    );
    expect(matchesIn('licht2 2licht licht', 'licht', { ...plain, wholeWord: true })).toEqual([
      [14, 19],
    ]);
  });

  it('treats whitespace-only queries literally, empty query and text find nothing', () => {
    expect(matchesIn('a b  c', ' ', plain)).toEqual([
      [1, 2],
      [3, 4],
      [4, 5],
    ]);
    expect(matchesIn('a  b', '  ', plain)).toEqual([[1, 3]]);
    expect(matchesIn('\t', '\t', plain)).toEqual([[0, 1]]);
    expect(matchesIn('a b', ' ', { ...plain, wholeWord: true })).toEqual([]);
    expect(matchesIn('', 'x', plain)).toEqual([]);
    expect(
      findMatches(
        [
          { id: 'a', lyrics: '' },
          { id: 'b', lyrics: 'x' },
        ],
        'x',
        plain,
      ),
    ).toEqual([{ sectionId: 'b', from: 0, to: 1 }]);
    expect(replaceAllIn('abc', '', 'x', plain)).toEqual({ text: 'abc', count: 0 });
  });

  it('case toggle changes only letter case, umlauts included', () => {
    expect(matchesIn('Äpfel äpfel', 'äpfel', plain)).toEqual([
      [0, 5],
      [6, 11],
    ]);
    expect(matchesIn('Äpfel äpfel', 'äpfel', { ...plain, caseSensitive: true })).toEqual([[6, 11]]);
  });

  it('enumerates overlapping occurrences non-overlapping, left to right', () => {
    expect(matchesIn('aaa', 'aa', plain)).toEqual([[0, 2]]);
    expect(matchesIn('aaaa', 'aa', plain)).toEqual([
      [0, 2],
      [2, 4],
    ]);
    expect(matchesIn('ababab', 'abab', plain)).toEqual([[0, 4]]);
  });

  it('matches across and adjacent to line breaks', () => {
    expect(matchesIn('a\nb\na b', 'a\nb', plain)).toEqual([[0, 3]]);
    expect(matchesIn('aa\naa', 'aa', plain)).toEqual([
      [0, 2],
      [3, 5],
    ]);
  });
});

describe('nextMatchIndex boundaries', () => {
  const matches = [
    { sectionId: 'a', from: 0, to: 2 },
    { sectionId: 'b', from: 4, to: 6 },
    { sectionId: 'b', from: 10, to: 12 },
  ];
  const order = ['z', 'a', 'b'];

  it('next finds the first match at or after the cursor from every position, wrapping', () => {
    expect(nextMatchIndex(matches, order, null, 0)).toBe(0);
    expect(nextMatchIndex(matches, order, 'z', 3)).toBe(0);
    expect(nextMatchIndex(matches, order, 'a', 0)).toBe(0);
    expect(nextMatchIndex(matches, order, 'a', 1)).toBe(1);
    expect(nextMatchIndex(matches, order, 'a', 2)).toBe(1);
    expect(nextMatchIndex(matches, order, 'b', 3)).toBe(1);
    expect(nextMatchIndex(matches, order, 'b', 4)).toBe(1);
    expect(nextMatchIndex(matches, order, 'b', 5)).toBe(2);
    expect(nextMatchIndex(matches, order, 'b', 6)).toBe(2);
    expect(nextMatchIndex(matches, order, 'b', 11)).toBe(0);
    expect(nextMatchIndex(matches, order, 'b', 12)).toBe(0);
    expect(nextMatchIndex(matches, order, 'b', 99)).toBe(0);
  });

  it('previous finds the last match ending at or before the cursor from every position, wrapping', () => {
    expect(nextMatchIndex(matches, order, null, 0, true)).toBe(2);
    expect(nextMatchIndex(matches, order, 'z', 3, true)).toBe(2);
    expect(nextMatchIndex(matches, order, 'a', 0, true)).toBe(2);
    expect(nextMatchIndex(matches, order, 'a', 1, true)).toBe(2);
    expect(nextMatchIndex(matches, order, 'a', 2, true)).toBe(0);
    expect(nextMatchIndex(matches, order, 'b', 4, true)).toBe(0);
    expect(nextMatchIndex(matches, order, 'b', 5, true)).toBe(0);
    expect(nextMatchIndex(matches, order, 'b', 6, true)).toBe(1);
    expect(nextMatchIndex(matches, order, 'b', 10, true)).toBe(1);
    expect(nextMatchIndex(matches, order, 'b', 12, true)).toBe(2);
    expect(nextMatchIndex(matches, order, 'b', 99, true)).toBe(2);
  });

  it('next and previous are inverse at match edges and cycle stably', () => {
    matches.forEach((match, i) => {
      expect(nextMatchIndex(matches, order, match.sectionId, match.from)).toBe(i);
      expect(nextMatchIndex(matches, order, match.sectionId, match.to, true)).toBe(i);
      expect(nextMatchIndex(matches, order, match.sectionId, match.to)).toBe(
        (i + 1) % matches.length,
      );
      expect(nextMatchIndex(matches, order, match.sectionId, match.from, true)).toBe(
        (i - 1 + matches.length) % matches.length,
      );
    });
    const single = [{ sectionId: 'a', from: 2, to: 4 }];
    expect(nextMatchIndex(single, ['a'], 'a', 0)).toBe(0);
    expect(nextMatchIndex(single, ['a'], 'a', 3)).toBe(0);
    expect(nextMatchIndex(single, ['a'], 'a', 99)).toBe(0);
    expect(nextMatchIndex(single, ['a'], 'a', 0, true)).toBe(0);
    expect(nextMatchIndex(single, ['a'], 'a', 3, true)).toBe(0);
    expect(nextMatchIndex(single, ['a'], 'a', 99, true)).toBe(0);
  });
});

describe('find properties', () => {
  const combiningAcute = String.fromCharCode(0x301);
  const piece = fc.constantFrom(
    'a',
    'A',
    'b',
    'ä',
    'Ä',
    'ß',
    '1',
    ' ',
    '_',
    '\n',
    '.',
    combiningAcute,
  );
  const textArb = fc.array(piece, { maxLength: 24 }).map((parts) => parts.join(''));
  const queryArb = fc.array(piece, { minLength: 1, maxLength: 4 }).map((parts) => parts.join(''));
  const optionsArb = fc.record({ caseSensitive: fc.boolean(), wholeWord: fc.boolean() });
  const folded = (value: string, caseSensitive: boolean) =>
    caseSensitive ? value : value.toLowerCase();

  it('spans are sorted, non-overlapping, in-bounds and equal the query (property)', () => {
    fc.assert(
      fc.property(textArb, queryArb, optionsArb, (text, query, options) => {
        const spans = matchesIn(text, query, options);
        const wordChar = /[\p{L}\p{M}\p{N}_]/u;
        let previousTo = 0;
        for (const [from, to] of spans) {
          expect(from).toBeGreaterThanOrEqual(previousTo);
          expect(to).toBeGreaterThan(from);
          expect(to).toBeLessThanOrEqual(text.length);
          expect(text.slice(from, to)).toHaveLength(query.length);
          expect(folded(text.slice(from, to), options.caseSensitive)).toBe(
            folded(query, options.caseSensitive),
          );
          if (options.wholeWord) {
            expect(from === 0 || !wordChar.test(text[from - 1] ?? '')).toBe(true);
            expect(to === text.length || !wordChar.test(text[to] ?? '')).toBe(true);
          }
          previousTo = to;
        }
      }),
    );
  });

  it('replaceAllIn count equals enumerated matches and length delta (property)', () => {
    const replacementArb = fc.array(piece, { maxLength: 4 }).map((parts) => parts.join(''));
    fc.assert(
      fc.property(
        textArb,
        queryArb,
        optionsArb,
        replacementArb,
        (text, query, options, replacement) => {
          const { text: next, count } = replaceAllIn(text, query, replacement, options);
          expect(count).toBe(matchesIn(text, query, options).length);
          expect(next.length).toBe(text.length + count * (replacement.length - query.length));
        },
      ),
    );
  });

  it('next/previous find a match iff one exists and follow the at-or-after / at-or-before spec (property)', () => {
    fc.assert(
      fc.property(
        textArb,
        textArb,
        queryArb,
        optionsArb,
        fc.constantFrom(null, 'a', 'b', 'z'),
        fc.integer({ min: 0, max: 28 }),
        fc.boolean(),
        (t1, t2, query, options, sectionId, offset, backwards) => {
          const matches = findMatches(
            [
              { id: 'a', lyrics: t1 },
              { id: 'b', lyrics: t2 },
            ],
            query,
            options,
          );
          const order = ['a', 'b'];
          const index = nextMatchIndex(matches, order, sectionId, offset, backwards);
          expect(index >= 0).toBe(matches.length > 0);
          if (matches.length === 0) return;
          const cursorOrder = sectionId ? order.indexOf(sectionId) : -1;
          let expected: number;
          if (backwards) {
            expected = matches.length - 1;
            matches.forEach((match, i) => {
              const o = order.indexOf(match.sectionId);
              if (o < cursorOrder || (o === cursorOrder && match.to <= offset)) expected = i;
            });
          } else {
            expected = 0;
            const found = matches.findIndex((match) => {
              const o = order.indexOf(match.sectionId);
              return o > cursorOrder || (o === cursorOrder && match.from >= offset);
            });
            if (found >= 0) expected = found;
          }
          expect(index).toBe(expected);
        },
      ),
    );
  });

  it('next and previous are inverse at match edges (property)', () => {
    fc.assert(
      fc.property(textArb, queryArb, optionsArb, (text, query, options) => {
        const matches = matchesIn(text, query, options).map(([from, to]) => ({
          sectionId: 'a',
          from,
          to,
        }));
        matches.forEach((match, i) => {
          expect(nextMatchIndex(matches, ['a'], 'a', match.from)).toBe(i);
          expect(nextMatchIndex(matches, ['a'], 'a', match.to, true)).toBe(i);
          expect(nextMatchIndex(matches, ['a'], 'a', match.to)).toBe((i + 1) % matches.length);
          expect(nextMatchIndex(matches, ['a'], 'a', match.from, true)).toBe(
            (i - 1 + matches.length) % matches.length,
          );
        });
      }),
    );
  });

  it('count across sections equals the sum of per-section matches (property)', () => {
    fc.assert(
      fc.property(textArb, textArb, queryArb, optionsArb, (t1, t2, query, options) => {
        const all = findMatches(
          [
            { id: 'a', lyrics: t1 },
            { id: 'b', lyrics: t2 },
          ],
          query,
          options,
        );
        expect(all.length).toBe(
          matchesIn(t1, query, options).length + matchesIn(t2, query, options).length,
        );
        expect(matchesIn(t1, '', options)).toEqual([]);
      }),
    );
  });
});
