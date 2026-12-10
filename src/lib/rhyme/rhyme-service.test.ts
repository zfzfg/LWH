import { describe, expect, it, vi } from 'vitest';
import type { SectionRhymeAnalysis } from '@/lib/backend/types';
import type { SongLanguage } from '@/lib/project/types';
import { RhymeService } from './rhyme-service';

const EMPTY: SectionRhymeAnalysis = { spans: [], groups: [], lines: [], vowels: [] };

function fakeAnalyze() {
  const calls: { language: SongLanguage; lines: string[] }[] = [];
  const analyze = (language: SongLanguage, lines: string[]) => {
    calls.push({ language, lines });
    return Promise.resolve(EMPTY);
  };
  return { analyze, calls };
}

describe('RhymeService (S11)', () => {
  it('debounces per section and caches by language and text', async () => {
    const { analyze, calls } = fakeAnalyze();
    const service = new RhymeService(analyze, 200);
    const first = service.analyzeSection('s1', 'de', 'Regen\nSegen');
    const second = service.analyzeSection('s1', 'de', 'Regen\nSegen');
    await service.flush();
    await first;
    await second;
    expect(calls).toEqual([{ language: 'de', lines: ['Regen', 'Segen'] }]);
    // Warm cache: no new backend call.
    await service.analyzeSection('s1', 'de', 'Regen\nSegen');
    expect(calls).toHaveLength(1);
    expect(service.peek('de', 'Regen\nSegen')).toEqual(EMPTY);
  });

  it('superseded text follows the latest analysis of its section', async () => {
    const { analyze, calls } = fakeAnalyze();
    const service = new RhymeService(analyze, 200);
    const stale = service.analyzeSection('s1', 'de', 'alt');
    const fresh = service.analyzeSection('s1', 'de', 'neu');
    await service.flush();
    await stale;
    await fresh;
    expect(calls).toEqual([{ language: 'de', lines: ['neu'] }]);
  });

  it('invalidate drops only the given language', async () => {
    const { analyze, calls } = fakeAnalyze();
    const service = new RhymeService(analyze, 200);
    void service.analyzeSection('s1', 'de', 'eins');
    void service.analyzeSection('s2', 'en', 'one');
    await service.flush();
    service.invalidate('de');
    expect(service.peek('de', 'eins')).toBeUndefined();
    expect(service.peek('en', 'one')).toEqual(EMPTY);
    await service.analyzeSection('s1', 'de', 'eins');
    expect(calls.filter((c) => c.language === 'de')).toHaveLength(2);
  });

  it('notifies listeners with fresh analyses', async () => {
    const { analyze } = fakeAnalyze();
    const service = new RhymeService(analyze, 200);
    const listener = vi.fn();
    service.subscribe(listener);
    void service.analyzeSection('s9', 'en', 'night\nlight');
    await service.flush();
    expect(listener).toHaveBeenCalledWith('s9', EMPTY);
  });
});
