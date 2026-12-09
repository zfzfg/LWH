import { describe, expect, it } from 'vitest';
import { detectUiLanguage, resolveUiLanguage } from './index';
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

  it('have a base key for every platform variant (`…_mac`)', () => {
    for (const key of enKeys.keys()) {
      if (key.endsWith('_mac')) expect(enKeys.has(key.slice(0, -4)), key).toBe(true);
    }
  });

  it('use typographic ellipses, never three dots', () => {
    for (const [key, value] of [...deKeys, ...enKeys]) {
      expect(value.includes('...'), key).toBe(false);
    }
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

describe('resolveUiLanguage', () => {
  it('prefers the setting, then the OS language', () => {
    expect(resolveUiLanguage('de', ['en-US'])).toBe('de');
    expect(resolveUiLanguage('system', ['de-CH'])).toBe('de');
    expect(resolveUiLanguage('system', ['ja'])).toBe('en');
  });
});
