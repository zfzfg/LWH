import { describe, expect, it } from 'vitest';
import { MockBackend } from '@/lib/backend/mock-backend';
import { demoPhoneticsWord, demoRhymes } from './demo-phonetics';

describe('demo phonetics (browser stand-in for the S10 engine)', () => {
  it('describes words with heuristic counts and user overrides', () => {
    expect(demoPhoneticsWord('de', 'Regen')).toMatchObject({
      syllableCount: 2,
      source: 'rules',
      rhymeKey: 'en',
    });
    expect(demoPhoneticsWord('de', '…')).toBeNull();
    expect(
      demoPhoneticsWord('de', 'Theater', { word: 'Theater', syllables: 2 })?.syllableCount,
    ).toBe(2);
  });

  it('finds spelling rhymes, filters kinds and syllables, never the word itself', () => {
    const all = demoRhymes('en', 'night', { kinds: [], limit: 10 });
    expect(all.map((r) => r.word)).toContain('light');
    expect(all.map((r) => r.word)).not.toContain('night');
    expect(all.every((r) => r.kind === 'perfect')).toBe(true);
    const two = demoRhymes('de', 'Regen', { kinds: ['perfect'], syllables: 2 });
    expect(two.length).toBeGreaterThan(0);
    expect(two.every((r) => r.syllables === 2)).toBe(true);
    expect(demoRhymes('de', 'xyz', { kinds: [] })).toEqual([]);
  });

  it('keeps a user dictionary in the mock backend', async () => {
    const backend = new MockBackend({ persist: false });
    await expect(backend.userLexiconSet('de', { word: 'Yallah' })).rejects.toMatchObject({
      code: 'invalidArgument',
    });
    const list = await backend.userLexiconSet('de', { word: ' Yallah ', syllables: 2 });
    expect(list).toEqual([{ word: 'Yallah', syllables: 2 }]);
    expect((await backend.phoneticsWord('de', 'yallah'))?.source).toBe('user');
    expect(await backend.userLexiconRemove('de', 'YALLAH')).toEqual([]);
    expect(await backend.rhymesFind('en', 'fire', { kinds: [] })).not.toHaveLength(0);
  });
});
