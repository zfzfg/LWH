import { describe, expect, it } from 'vitest';
import { detectUiLanguage } from './index';
import de from './locales/de.json';
import en from './locales/en.json';

interface Tree {
  [key: string]: string | Tree;
}

function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

describe('locales', () => {
  const deKeys = flatten(de);
  const enKeys = flatten(en);

  it('have the same keys in DE and EN', () => {
    expect([...deKeys.keys()].sort()).toEqual([...enKeys.keys()].sort());
  });

  it('have no empty values', () => {
    for (const [key, value] of [...deKeys, ...enKeys]) {
      expect(value.trim(), key).not.toBe('');
    }
  });
});

describe('detectUiLanguage', () => {
  it('picks the first supported base language', () => {
    expect(detectUiLanguage(['fr-FR', 'de-AT', 'en-US'])).toBe('de');
    expect(detectUiLanguage(['en-GB'])).toBe('en');
  });

  it('falls back to English', () => {
    expect(detectUiLanguage(['tr-TR'])).toBe('en');
    expect(detectUiLanguage([])).toBe('en');
  });
});
