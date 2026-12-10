import { tokenizeWords } from '@/lib/phonetics/heuristic-syllables';

export interface WordAt {
  /** The word text as written. */
  word: string;
  /** Line index (0-based) inside the section text. */
  line: number;
  /** Start offset inside the line (UTF-16). */
  start: number;
  /** End offset inside the line (UTF-16, exclusive). */
  end: number;
  /** Absolute offset in the section text (UTF-16). */
  from: number;
  /** Absolute end offset in the section text (UTF-16, exclusive). */
  to: number;
}

/**
 * Word token containing `offset` (absolute, UTF-16) in `text`, using the
 * shared lyric tokenizer. A cursor directly after a word still counts as on
 * that word (typing at the end keeps the word context for the rhyme tab).
 */
export function wordAtOffset(text: string, offset: number): WordAt | null {
  const lines = text.split('\n');
  let base = 0;
  for (let line = 0; line < lines.length; line++) {
    const lineText = lines[line] ?? '';
    const local = offset - base;
    if (local <= lineText.length) {
      for (const token of tokenizeWords(lineText)) {
        if (local >= token.start && local <= token.end) {
          return {
            word: token.text,
            line,
            start: token.start,
            end: token.end,
            from: base + token.start,
            to: base + token.end,
          };
        }
      }
      return null;
    }
    base += lineText.length + 1;
  }
  return null;
}
