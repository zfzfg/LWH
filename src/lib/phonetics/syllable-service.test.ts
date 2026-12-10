import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinePhonetics, SongLanguage } from '@/lib/backend/bindings';
import { analyzeLineHeuristic } from './heuristic-syllables';
import { SyllableService } from './syllable-service';

function fakeAnalyze() {
  const calls: { language: SongLanguage; lines: string[] }[] = [];
  const analyze = (language: SongLanguage, lines: string[]): Promise<LinePhonetics[]> => {
    calls.push({ language, lines });
    return Promise.resolve(lines.map((l) => analyzeLineHeuristic(language, l)));
  };
  return { analyze, calls };
}

describe('SyllableService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('batches requests after the debounce and caches per language and text', async () => {
    const { analyze, calls } = fakeAnalyze();
    const service = new SyllableService(analyze, 150);
    const listener = vi.fn();
    service.subscribe(listener);
    service.request('de', ['Regen', 'Stadt', '']);
    service.request('de', ['Regen', 'Licht']);
    expect(service.get('de', 'Regen')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(149);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual([{ language: 'de', lines: ['Regen', 'Stadt', 'Licht'] }]);
    expect(service.get('de', 'Regen')?.syllables).toBe(2);
    expect(service.get('en', 'Regen')).toBeUndefined();
    expect(service.get('de', '   ')?.syllables).toBe(0);
    expect(listener).toHaveBeenCalledTimes(1);
    // Cached lines are not requested again.
    service.request('de', ['Regen']);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toHaveLength(1);
  });

  it('evicts the least recently used lines', async () => {
    const { analyze } = fakeAnalyze();
    const service = new SyllableService(analyze, 0, 2);
    service.request('en', ['one', 'two']);
    await service.flush();
    service.get('en', 'one'); // touch
    service.request('en', ['three']);
    await service.flush();
    expect(service.size).toBe(2);
    expect(service.get('en', 'two')).toBeUndefined();
    expect(service.get('en', 'one')).toBeDefined();
  });

  it('invalidate drops one language and notifies listeners (S11)', async () => {
    const { analyze } = fakeAnalyze();
    const service = new SyllableService(analyze, 0);
    const listener = vi.fn();
    service.subscribe(listener);
    service.request('de', ['Regen']);
    service.request('en', ['rain']);
    await service.flush();
    expect(service.get('de', 'Regen')).toBeDefined();
    listener.mockClear();
    service.invalidate('de');
    expect(service.get('de', 'Regen')).toBeUndefined();
    expect(service.get('en', 'rain')).toBeDefined();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('retries after a failed analysis without throwing', async () => {
    let fail = true;
    const service = new SyllableService((language, lines) => {
      if (fail) {
        fail = false;
        return Promise.reject(new Error('offline'));
      }
      return Promise.resolve(lines.map((l) => analyzeLineHeuristic(language, l)));
    }, 10);
    service.request('en', ['hello']);
    await vi.advanceTimersByTimeAsync(10);
    expect(service.get('en', 'hello')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10);
    expect(service.get('en', 'hello')?.syllables).toBe(2);
  });

  it('drops results that were in flight when the dictionary changed (S13b)', async () => {
    // Regression: a batch started before `invalidate` stored the old
    // pronunciation's count afterwards, so the gutter kept the stale value.
    let count = 2;
    const resolvers: (() => void)[] = [];
    const analyze = (_language: SongLanguage, lines: string[]): Promise<LinePhonetics[]> => {
      const value = count;
      return new Promise((resolve) => {
        resolvers.push(() => {
          resolve(lines.map(() => ({ syllables: value, words: [] })));
        });
      });
    };
    const service = new SyllableService(analyze, 150);
    service.request('en', ['skrrt']);
    const first = service.flush();
    count = 1;
    service.invalidate('en');
    resolvers.shift()?.();
    await first;
    expect(service.peek('en', 'skrrt')).toBeUndefined();
    const second = service.flush();
    resolvers.shift()?.();
    await second;
    expect(service.peek('en', 'skrrt')?.syllables).toBe(1);
  });
});
