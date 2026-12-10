import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/lib/backend/defaults';
import { defaultSectionName, makeEmptySection } from './section-ops';
import {
  defaultBarsPerLine,
  sectionColor,
  sectionKindLabel,
  setSectionTypes,
} from './section-types';

afterEach(() => {
  setSectionTypes(DEFAULT_SETTINGS.sectionTypes);
});

describe('section types (S15)', () => {
  it('uses translations and the built-in colours by default', () => {
    expect(sectionKindLabel('hook')).toBe('Hook');
    expect(sectionColor('verse')).toBe('var(--lwh-section-verse)');
    expect(defaultBarsPerLine('verse')).toBe(1);
  });

  it('applies custom names, colours and bars per line', () => {
    setSectionTypes({
      ...DEFAULT_SETTINGS.sectionTypes,
      hook: { label: 'Refrain', color: 'violet', barsPerLine: 2 },
      verse: { label: '', color: 'amber', barsPerLine: 0.5 },
    });
    expect(sectionKindLabel('hook')).toBe('Refrain');
    expect(sectionColor('hook')).toBe('var(--lwh-section-violet)');
    expect(sectionColor('verse')).toBe('var(--lwh-section-hook)');
    expect(defaultSectionName('hook', 2)).toBe('Refrain 2');
    expect(defaultSectionName('verse', 1)).toBe('Verse 1');
    expect(makeEmptySection('hook', 0, 8, 'Refrain').barsPerLine).toBe(2);
    expect(makeEmptySection('verse', 0, 8, 'Verse 1').barsPerLine).toBe(0.5);
    expect(makeEmptySection('outro', 0, 8, 'Outro').barsPerLine).toBe(1);
  });
});
