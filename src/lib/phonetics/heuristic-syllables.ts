import type { LinePhonetics, SongLanguage, WordSyllables } from '@/lib/backend/bindings';

/**
 * TypeScript port of `lwh_core::phonetics::heuristic` for the browser demo
 * (`MockBackend`). The desktop app always uses the Rust implementation; both
 * are tested against `crates/lwh-core/tests/fixtures/syllables.json` so they
 * stay equivalent. Since S10 the Rust side uses lexica (CMUdict, German G2P);
 * this port stays the rough demo stand-in and the shared fixture its contract.
 */

const APOSTROPHES = new Set(["'", '’', '‘', '`']);
// Rust `char::is_alphanumeric` / `is_alphabetic` use the Unicode Alphabetic
// property, which also covers vowel signs (Arabic harakat, Hebrew points,
// Indic signs) and letter numbers – `\p{L}` alone splits such words apart.
const isAlnum = (c: string) => /[\p{Alphabetic}\p{N}]/u.test(c);
const isLetter = (c: string) => /\p{Alphabetic}/u.test(c);
// Rust `is_combining_mark` ranges: a combining mark continues an open word
// (NFD accents) but never starts one.
const isCombiningMark = (c: string) =>
  // eslint-disable-next-line no-misleading-character-class -- ranges mirror Rust exactly
  /[\u0300-\u036f\u0483-\u0489\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/u.test(c);

export interface WordToken {
  text: string;
  /** UTF-16 offsets (JavaScript string indices). */
  start: number;
  end: number;
}

/** Same rules as `tokenize_words`: letters/digits joined across inner apostrophes. */
export function tokenizeWords(line: string): WordToken[] {
  const chars = Array.from(line);
  const tokens: WordToken[] = [];
  let offset = 0;
  let start: number | null = null;
  for (const [i, c] of chars.entries()) {
    const next = chars[i + 1];
    const joins =
      isAlnum(c) ||
      (start !== null && isCombiningMark(c)) ||
      (APOSTROPHES.has(c) && start !== null && next !== undefined && isAlnum(next));
    if (joins) {
      start ??= offset;
    } else if (start !== null) {
      tokens.push({ text: line.slice(start, offset), start, end: offset });
      start = null;
    }
    offset += c.length;
  }
  if (start !== null) tokens.push({ text: line.slice(start), start, end: offset });
  return tokens;
}

const VOWELS_DE = new Set(['a', 'e', 'i', 'o', 'u', 'ä', 'ö', 'ü', 'y', 'á', 'à', 'é', 'è', 'ê']);
const VOWELS_EN = new Set(['a', 'e', 'i', 'o', 'u', 'y', 'é', 'è', 'ê']);

function vowelGroups(w: string[], vowels: Set<string>): [number, number][] {
  const groups: [number, number][] = [];
  let start: number | null = null;
  for (const [i, c] of w.entries()) {
    const vowel = vowels.has(c) && !(c === 'u' && i > 0 && w[i - 1] === 'q');
    if (vowel && start === null) start = i;
    else if (!vowel && start !== null) {
      groups.push([start, i]);
      start = null;
    }
  }
  if (start !== null) groups.push([start, w.length]);
  return groups;
}

const ONE_NUCLEUS_DE = new Set(['ei', 'ai', 'au', 'eu', 'äu', 'ie', 'aa', 'ee', 'oo', 'ey', 'ay']);

function german(w: string[]): number {
  let count = 0;
  for (const [start, end] of vowelGroups(w, VOWELS_DE)) {
    const group = w.slice(start, end);
    let i = 0;
    while (i < group.length) {
      const pair = group.length >= i + 2 ? `${group[i] ?? ''}${group[i + 1] ?? ''}` : null;
      const merged = pair !== null && ONE_NUCLEUS_DE.has(pair);
      const atWordEnd = end === w.length || (end + 1 === w.length && w[end] === 'n');
      const latinIe =
        pair === 'ie' &&
        i === 0 &&
        group.length === 2 &&
        start > 0 &&
        w[start - 1] === 'l' &&
        atWordEnd;
      const hiatusEum = pair === 'eu' && end + 1 === w.length && w[end] === 'm';
      i += merged && !latinIe && !hiatusEum ? 2 : 1;
      count += 1;
    }
  }
  return count;
}

const HIATUS_EN = new Set(['ia', 'io', 'iu', 'ua', 'uo']);

function english(w: string[]): number {
  const groups = vowelGroups(w, VOWELS_EN);
  let count = groups.filter(
    ([s, e]) => !(s === 0 && e === 1 && w[0] === 'y' && w.length > 1),
  ).length;
  if (w.length <= 3) return Math.max(1, count);
  const n = w.length;
  const before = (k: number): string | undefined => w[n - 1 - k];
  const isCons = (c: string | undefined) => c !== undefined && !VOWELS_EN.has(c);
  for (const [s, e] of groups) {
    for (let i = s; i < e - 1; i++) {
      const pair = `${w[i] ?? ''}${w[i + 1] ?? ''}`;
      const prev = w[i - 1];
      const palatal = pair.startsWith('i') && ['t', 's', 'c', 'x', 'g'].includes(prev ?? '');
      if (HIATUS_EN.has(pair) && !palatal) count += 1;
    }
  }
  const last = w[n - 1];
  if (last === 'e') {
    const consonantLe = before(1) === 'l' && isCons(before(2));
    if (isCons(before(1)) && !consonantLe) count -= 1;
  } else if (last === 's' && before(1) === 'e') {
    const b2 = before(2);
    const sibilant =
      ['s', 'x', 'z', 'c', 'g'].includes(b2 ?? '') ||
      (b2 === 'h' && ['s', 'c'].includes(before(3) ?? ''));
    if (isCons(b2) && !sibilant && !(b2 === 'l' && isCons(before(3)))) count -= 1;
  } else if (last === 'd' && before(1) === 'e') {
    const b2 = before(2);
    if (isCons(b2) && b2 !== 't' && b2 !== 'd') count -= 1;
  }
  return Math.max(1, count);
}

/** Syllables of one word token (≥ 1 with letters or digits, 0 otherwise). */
export function countWordSyllables(language: SongLanguage, word: string): number {
  const letters = Array.from(word)
    .filter(isLetter)
    .flatMap((c) => Array.from(c.toLowerCase()));
  if (letters.length === 0) return Array.from(word).filter((c) => /[0-9]/.test(c)).length;
  return Math.max(1, language === 'de' ? german(letters) : english(letters));
}

/** Parenthesis depth before every UTF-16 offset of `line` (ad-libs, S10). */
function parenDepths(line: string): number[] {
  const depths: number[] = [];
  let depth = 0;
  for (const c of line) {
    // One entry per UTF-16 unit of the character (surrogate pairs take two).
    depths.push(...Array.from({ length: c.length }, () => depth));
    if (c === '(') depth += 1;
    else if (c === ')') depth = Math.max(0, depth - 1);
  }
  depths.push(depth);
  return depths;
}

/** Line analysis with the same shape as the `phonetics_analyze_lines` command. */
export function analyzeLineHeuristic(language: SongLanguage, line: string): LinePhonetics {
  const depths = parenDepths(line);
  const words: WordSyllables[] = tokenizeWords(line).map((token) => ({
    start: token.start,
    end: token.end,
    syllables: countWordSyllables(language, token.text),
    adlib: (depths[token.start] ?? 0) > 0,
  }));
  return { syllables: words.reduce((sum, w) => sum + w.syllables, 0), words };
}

/** Syllables of a line, optionally without ad-libs in parentheses (S10). */
export function lineSyllables(phonetics: LinePhonetics, countAdlibs: boolean): number {
  if (countAdlibs) return phonetics.syllables;
  return phonetics.words.reduce((sum, w) => sum + (w.adlib ? 0 : w.syllables), 0);
}
