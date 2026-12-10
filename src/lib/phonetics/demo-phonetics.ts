import type {
  LineRhymeInfo,
  RhymeGroupInfo,
  RhymeKind,
  RhymeQuery,
  RhymeSpan,
  RhymeSuggestion,
  SectionRhymeAnalysis,
  UserLexiconEntry,
  VowelSpan,
  WordPhonetics,
} from '@/lib/backend/types';
import type { SongLanguage } from '@/lib/project/types';
import { analyzeLineHeuristic, countWordSyllables, tokenizeWords } from './heuristic-syllables';

/**
 * Browser-demo stand-ins for the S10 phonetics commands (`MockBackend`). The
 * desktop app uses the Rust engine (CMUdict, German G2P, hyphenation
 * patterns); here spelling approximates sound: the rhyme tail is the letters
 * from the last vowel group on. Good enough to exercise the UI, not a
 * phonetics engine.
 */

const VOWEL_GROUP = /[aeiouyäöü]+/gu;

/** Self-written demo vocabulary (no lyrics). */
const DEMO_WORDS: Record<SongLanguage, string[]> = {
  de: [
    'nacht',
    'macht',
    'gedacht',
    'acht',
    'pracht',
    'licht',
    'sicht',
    'gedicht',
    'pflicht',
    'nicht',
    'regen',
    'segen',
    'wegen',
    'gegen',
    'leben',
    'geben',
    'schweben',
    'herz',
    'schmerz',
    'scherz',
    'stadt',
    'satt',
    'glatt',
    'blatt',
    'zeit',
    'weit',
    'bereit',
    'streit',
    'feuer',
    'teuer',
    'abenteuer',
    'straße',
    'nase',
    'phase',
    'kalt',
    'halt',
    'wald',
    'bald',
    'hart',
    'start',
  ],
  en: [
    'night',
    'light',
    'right',
    'fight',
    'bright',
    'tight',
    'time',
    'line',
    'mine',
    'shine',
    'fire',
    'higher',
    'wire',
    'desire',
    'money',
    'honey',
    'funny',
    'sunny',
    'flow',
    'show',
    'know',
    'glow',
    'city',
    'pretty',
    'heart',
    'start',
    'apart',
    'dark',
    'spark',
    'park',
    'rain',
    'pain',
    'chain',
    'brain',
    'street',
    'beat',
    'heat',
    'feet',
    'love',
    'above',
  ],
};

/** German demo nouns (display capitalized in the rhyme tab, B22). */
const DEMO_GERMAN_NOUNS = new Set([
  'nacht',
  'licht',
  'gedicht',
  'regen',
  'segen',
  'herz',
  'schmerz',
  'scherz',
  'stadt',
  'blatt',
  'zeit',
  'streit',
  'feuer',
  'abenteuer',
  'straße',
  'nase',
  'phase',
  'wald',
  'start',
]);

function tail(word: string): { tail: string; vowel: string } {
  const lower = word.toLowerCase();
  const groups = [...lower.matchAll(VOWEL_GROUP)];
  const last = groups.at(-1);
  if (!last) return { tail: lower, vowel: '' };
  return { tail: lower.slice(last.index), vowel: last[0] };
}

/** Word details from the heuristic (no IPA in the demo). */
export function demoPhoneticsWord(
  language: SongLanguage,
  word: string,
  user?: UserLexiconEntry,
): WordPhonetics | null {
  const trimmed = word.trim();
  const syllableCount = user?.syllables ?? countWordSyllables(language, trimmed);
  if (syllableCount === 0) return null;
  return {
    word: trimmed,
    phonemes: [],
    syllables: [],
    syllableCount,
    source: user ? 'user' : 'rules',
    ipa: user?.ipa ?? '',
    hyphenation: [trimmed],
    rhymeKey: tail(trimmed).tail,
    vowels: [...trimmed.toLowerCase().matchAll(VOWEL_GROUP)].map((m) => m[0]),
  };
}

/** Rhyme suggestions from the demo vocabulary by spelling. */
export function demoRhymes(
  language: SongLanguage,
  word: string,
  query: RhymeQuery,
): RhymeSuggestion[] {
  const target = tail(word);
  if (!target.vowel) return [];
  const kinds: RhymeKind[] =
    query.kinds.length > 0 ? query.kinds : ['perfect', 'slant', 'assonance'];
  const self = word.trim().toLowerCase();
  const results: RhymeSuggestion[] = [];
  DEMO_WORDS[language].forEach((candidate, index) => {
    if (candidate === self) return;
    const t = tail(candidate);
    const kind: RhymeKind | null =
      t.tail === target.tail ? 'perfect' : t.vowel === target.vowel ? 'assonance' : null;
    if (!kind || !kinds.includes(kind)) return;
    const syllables = countWordSyllables(language, candidate);
    if (query.syllables != null && query.syllables !== syllables) return;
    const score = kind === 'perfect' ? 0.85 : 0.4;
    results.push({
      word: candidate,
      kind,
      score,
      rankScore: score * (1 - index / 200),
      syllables,
      matchedSyllables: 1,
      frequencyRank: index + 1,
      capitalized: language === 'de' && DEMO_GERMAN_NOUNS.has(candidate),
    });
  });
  results.sort((a, b) => b.rankScore - a.rankScore);
  return results.slice(0, query.limit ?? 50);
}

/** Small self-written demo synonym map (the desktop app uses WordNet/OpenThesaurus). */
const DEMO_SYNONYMS: Record<SongLanguage, Record<string, string[]>> = {
  de: {
    nacht: ['Dunkelheit'],
    stadt: ['Metropole'],
    herz: ['Seele'],
    liebe: ['Leidenschaft'],
    traum: ['Vision'],
    regen: ['Niederschlag'],
    feuer: ['Flamme'],
    licht: ['Schein'],
    zeit: ['Moment'],
    leben: ['Existenz'],
    glück: ['Zufriedenheit'],
    wut: ['Zorn'],
  },
  en: {
    night: ['darkness'],
    city: ['town'],
    heart: ['soul'],
    love: ['passion'],
    dream: ['vision'],
    fire: ['flame'],
    light: ['glow'],
    time: ['moment'],
    life: ['existence'],
    happy: ['glad'],
    street: ['road'],
    rain: ['shower'],
  },
};

/** Demo synonyms by spelling map (S11). */
export function demoSynonyms(language: SongLanguage, word: string): string[] {
  return DEMO_SYNONYMS[language][word.trim().toLowerCase()] ?? [];
}

const DEMO_STOPWORDS: Record<SongLanguage, Set<string>> = {
  de: new Set(['die', 'der', 'das', 'und', 'ich', 'du', 'ist', 'ein', 'eine', 'nicht']),
  en: new Set(['the', 'a', 'an', 'and', 'i', 'you', 'is', 'my', 'to', 'of']),
};

function schemeLetter(index: number): string {
  let letters = '';
  let rest = index;
  for (;;) {
    letters = String.fromCharCode(65 + (rest % 26)) + letters;
    rest = Math.floor(rest / 26);
    if (rest === 0) return letters;
    rest -= 1;
  }
}

/**
 * Spelling-based stand-in for the Rust section rhyme analysis (S11): end
 * words grouped by their last vowel group (perfect = same tail, otherwise
 * assonance), internal words matched in a ±2-line window. Same output shape
 * as `rhymes_analyze`, deliberately rougher than the phonetic engine.
 */
export function demoRhymeAnalysis(language: SongLanguage, lines: string[]): SectionRhymeAnalysis {
  const tokensByLine = lines.map((line) => tokenizeWords(line));
  const endWordOf = (line: number) => tokensByLine[line]?.at(-1);
  const matchKind = (a: string, b: string): RhymeKind | null => {
    if (a.toLowerCase() === b.toLowerCase()) return null;
    const ta = tail(a);
    const tb = tail(b);
    if (!ta.vowel) return null;
    return ta.tail === tb.tail ? 'perfect' : ta.vowel === tb.vowel ? 'assonance' : null;
  };

  // Union-find over lines (end groups) and word nodes (internal groups).
  const lineParent = lines.map((_, i) => i);
  const findLine = (x: number): number => {
    let root = x;
    while (lineParent[root] !== root) root = lineParent[root] ?? x;
    return root;
  };
  for (let i = 0; i < lines.length; i++) {
    const a = endWordOf(i);
    if (!a) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const b = endWordOf(j);
      if (b && matchKind(a.text, b.text)) {
        const ra = findLine(i);
        const rb = findLine(j);
        if (ra !== rb) lineParent[rb] = ra;
      }
    }
  }

  interface WordRef {
    line: number;
    start: number;
    end: number;
    text: string;
  }
  const internalCandidates: WordRef[] = [];
  tokensByLine.forEach((tokens, line) => {
    tokens.forEach((token, idx) => {
      if (idx === tokens.length - 1) return;
      if (
        countWordSyllables(language, token.text) === 1 &&
        DEMO_STOPWORDS[language].has(token.text.toLowerCase())
      ) {
        return;
      }
      internalCandidates.push({ line, start: token.start, end: token.end, text: token.text });
    });
  });
  const wordParent = internalCandidates.map((_, i) => i);
  const findWord = (x: number): number => {
    let root = x;
    while (wordParent[root] !== root) root = wordParent[root] ?? x;
    return root;
  };
  const internalMatches = new Set<number>();
  internalCandidates.forEach((candidate, i) => {
    internalCandidates.forEach((other, j) => {
      if (j <= i || other.line > candidate.line + 2) return;
      if (matchKind(candidate.text, other.text)) {
        const ra = findWord(i);
        const rb = findWord(j);
        if (ra !== rb) {
          wordParent[rb] = ra;
          internalMatches.add(i);
          internalMatches.add(j);
        }
      }
    });
  });

  const spans: RhymeSpan[] = [];
  const groups: RhymeGroupInfo[] = [];
  const lineGroup = new Map<number, number>();
  const lineSchema = new Map<number, string>();
  const endGroupByRoot = new Map<number, number>();
  let letterCounter = 0;
  lines.forEach((_, i) => {
    const root = findLine(i);
    const word = endWordOf(i);
    if (!word) return;
    // Only lines that actually rhyme with another line (root has a peer).
    const peers = lines.some(
      (__, j) => j !== i && findLine(j) === root && endWordOf(j) !== undefined,
    );
    if (!peers) return;
    let groupId = endGroupByRoot.get(root);
    if (groupId === undefined) {
      groupId = groups.length;
      const letter = schemeLetter(letterCounter++);
      endGroupByRoot.set(root, groupId);
      groups.push({
        id: groupId,
        letter,
        key: `demo:${tail(word.text).tail}`,
        kind: 'perfect',
        syllables: 1,
      });
      lineSchema.set(i, letter);
    }
    lineGroup.set(i, groupId);
    const kind = matchKind(word.text, endWordOf(firstPeer(lines, findLine, i))?.text ?? '');
    spans.push({
      line: i,
      start: word.start,
      end: word.end,
      group: groupId,
      kind: kind ?? 'assonance',
      syllables: 1,
      role: 'end',
    });
    const schema = lineSchema.get(i) ?? groups[groupId]?.letter;
    if (schema) lineSchema.set(i, schema);
  });

  const internalGroupByRoot = new Map<number, number>();
  internalCandidates.forEach((candidate, i) => {
    if (!internalMatches.has(i)) return;
    const root = findWord(i);
    let groupId = internalGroupByRoot.get(root);
    if (groupId === undefined) {
      groupId = groups.length;
      internalGroupByRoot.set(root, groupId);
      groups.push({
        id: groupId,
        letter: null,
        key: `demo-internal:${tail(candidate.text).tail}`,
        kind: 'assonance',
        syllables: 1,
      });
    }
    spans.push({
      line: candidate.line,
      start: candidate.start,
      end: candidate.end,
      group: groupId,
      kind: 'assonance',
      syllables: 1,
      role: 'internal',
    });
  });

  const linesOut: LineRhymeInfo[] = [];
  const vowels: VowelSpan[] = [];
  lines.forEach((lineText, line) => {
    const phonetics = analyzeLineHeuristic(language, lineText);
    if (phonetics.syllables === 0) return;
    const pattern = (tokensByLine[line] ?? [])
      .map((token) => {
        const n = countWordSyllables(language, token.text);
        return '●' + '○'.repeat(Math.max(0, n - 1));
      })
      .join(' ');
    linesOut.push({
      line,
      schema: lineSchema.get(line) ?? null,
      group: lineGroup.get(line) ?? null,
      syllables: phonetics.syllables,
      stressPattern: pattern,
    });
    tokensByLine[line]?.forEach((token) => {
      const slice = token.text.toLowerCase();
      let first = true;
      for (const match of slice.matchAll(VOWEL_GROUP)) {
        vowels.push({
          line,
          start: token.start + match.index,
          end: token.start + match.index + match[0].length,
          stressed: first,
        });
        first = false;
      }
    });
  });

  spans.sort((a, b) => a.line - b.line || a.start - b.start);
  return { spans, groups, lines: linesOut, vowels };
}

function firstPeer(lines: string[], findLine: (x: number) => number, self: number): number {
  const root = findLine(self);
  for (let j = 0; j < lines.length; j++) {
    if (j !== self && findLine(j) === root) return j;
  }
  return self;
}
