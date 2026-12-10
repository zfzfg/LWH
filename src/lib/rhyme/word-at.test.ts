import { describe, expect, it } from 'vitest';
import { wordAtOffset } from './word-at';

describe('wordAtOffset (S11)', () => {
  const text = 'Neonlicht im Regen\nzweite Zeile hier';

  it('finds the word and its line-local offsets', () => {
    const hit = wordAtOffset(text, text.indexOf('Regen') + 2);
    expect(hit).toMatchObject({ word: 'Regen', line: 0 });
    expect(text.slice(hit?.from, hit?.to)).toBe('Regen');
  });

  it('works across lines and at word ends', () => {
    const hit = wordAtOffset(text, text.indexOf('Zeile') + 5);
    expect(hit?.word).toBe('Zeile');
    expect(hit?.line).toBe(1);
  });

  it('returns null between words and in empty text', () => {
    expect(wordAtOffset('ab  cd', 3)).toBeNull();
    expect(wordAtOffset('', 0)).toBeNull();
  });
});
