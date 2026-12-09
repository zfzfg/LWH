import type { KeyEstimate } from '@/lib/backend/types';

const ROOT_NAMES: Record<string, string[]> = {
  en: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  de: ['C', 'Cis', 'D', 'Dis', 'E', 'F', 'Fis', 'G', 'Gis', 'A', 'Ais', 'H'],
};

/**
 * Localized key label for the toolbar chip (plan S06, optional key estimate).
 * German convention: „a-Moll“ / „C-Dur“; English: „A minor“ / „C major“.
 * The mode words come from i18n (`key.major`/`key.minor`) at the call site.
 */
export function keyLabel(
  key: KeyEstimate,
  language: string,
  majorWord: string,
  minorWord: string,
): string {
  const lang = language.toLowerCase().startsWith('de') ? 'de' : 'en';
  const names = ROOT_NAMES[lang] ?? ROOT_NAMES.en ?? [];
  const root = names[key.root % 12] ?? 'C';
  if (lang === 'de') {
    return key.mode === 'major' ? `${root}-${majorWord}` : `${root.toLowerCase()}-${minorWord}`;
  }
  return `${root} ${key.mode === 'major' ? majorWord : minorWord}`;
}
