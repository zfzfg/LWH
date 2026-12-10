import type {
  RhymeKind,
  RhymeQuery,
  RhymeSuggestion,
  UserLexiconEntry,
  WordPhonetics,
} from '@/lib/backend/types';
import type { SongLanguage } from '@/lib/project/types';
import { countWordSyllables } from './heuristic-syllables';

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
    });
  });
  results.sort((a, b) => b.rankScore - a.rankScore);
  return results.slice(0, query.limit ?? 50);
}
