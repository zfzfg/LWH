import { describe, expect, it } from 'vitest';
import { MockBackend } from './mock-backend';
import type { AiProviderConfig, AiRunRequest } from './types';

const OPENAI_PROVIDER: AiProviderConfig = {
  id: 'p-openai',
  kind: 'openai',
  name: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-test',
  temperature: 0.7,
};

function request(overrides: Partial<AiRunRequest> = {}): AiRunRequest {
  return {
    requestId: 'req-1',
    task: 'nextLine',
    language: 'de',
    providerId: 'p-openai',
    contextLines: ['Erste Zeile'],
    keywords: [],
    rhymeCandidates: [],
    ...overrides,
  };
}

describe('MockBackend AI (S12)', () => {
  it('reports key presence without ever returning the key', async () => {
    const backend = new MockBackend({
      settings: { aiProviders: [OPENAI_PROVIDER], aiEnabled: true },
    });
    expect(await backend.aiProviderStatuses()).toEqual([{ id: 'p-openai', hasKey: false }]);
    expect(await backend.aiSetKey('p-openai', 'sk-test-123')).toBe(true);
    expect(await backend.aiProviderStatuses()).toEqual([{ id: 'p-openai', hasKey: true }]);
    expect(await backend.aiSetKey('p-openai', null)).toBe(false);
    expect(await backend.aiProviderStatuses()).toEqual([{ id: 'p-openai', hasKey: false }]);
  });

  it('rejects runs without key or while AI is off with coded errors', async () => {
    const off = new MockBackend({ settings: { aiProviders: [OPENAI_PROVIDER] } });
    await expect(off.aiRun(request())).rejects.toMatchObject({ code: 'aiNotConfigured' });
    const on = new MockBackend({
      settings: { aiProviders: [OPENAI_PROVIDER], aiEnabled: true },
    });
    await expect(on.aiRun(request())).rejects.toMatchObject({ code: 'aiNoKey' });
    await expect(on.aiListModels('unknown')).rejects.toMatchObject({
      code: 'aiNotConfigured',
    });
  });

  it('streams deltas and returns checked suggestions', async () => {
    const backend = new MockBackend({
      settings: { aiProviders: [OPENAI_PROVIDER], aiEnabled: true },
      aiKeys: { 'p-openai': 'sk-test-123' },
    });
    const deltas: string[] = [];
    const suggestions = await backend.aiRun(request({ count: 2, targetSyllables: 12 }), (delta) => {
      deltas.push(delta);
    });
    expect(deltas.join('')).toContain('suggestions');
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]?.targetSyllables).toBe(12);
    for (const suggestion of suggestions) {
      expect(suggestion.syllables).toBeGreaterThan(0);
      // Flexible range like Rust (S15): 12 ± 1.
      expect(suggestion.syllableTolerance).toBe(1);
      expect(suggestion.matchesSyllables).toBe(Math.abs(suggestion.syllables - 12) <= 1);
    }
  });

  it('lists models and tests the connection', async () => {
    const backend = new MockBackend({
      settings: { aiProviders: [OPENAI_PROVIDER], aiEnabled: true },
    });
    expect(await backend.aiListModels('p-openai')).toContain('gpt-test');
    expect(await backend.aiTestConnection('p-openai')).toEqual({
      providerId: 'p-openai',
      modelCount: 3,
      modelListAvailable: true,
      configuredModelListed: true,
    });
  });

  it('can be cancelled mid-stream', async () => {
    const backend = new MockBackend({
      settings: { aiProviders: [OPENAI_PROVIDER], aiEnabled: true },
      aiKeys: { 'p-openai': 'sk-test-123' },
    });
    const running = backend.aiRun(request());
    const cancelling = backend.aiCancel('req-1');
    await expect(running).rejects.toMatchObject({ code: 'cancelled' });
    await cancelling;
  });
});
