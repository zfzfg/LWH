import { beforeEach, describe, expect, it } from 'vitest';
import { MockBackend } from '@/lib/backend/mock-backend';
import type { AiRunRequest, AiSuggestion } from '@/lib/backend/types';
import { useAiStore } from './aiStore';

function request(): AiRunRequest {
  return {
    requestId: '',
    task: 'nextLine',
    language: 'de',
    providerId: 'demo-local',
    contextLines: [],
    keywords: [],
    rhymeCandidates: [],
  };
}

const ENABLED = {
  aiEnabled: true,
  aiProviders: [
    {
      id: 'demo-local',
      kind: 'openaiCompatible' as const,
      name: 'Demo',
      baseUrl: 'http://localhost:11434/v1',
      model: 'demo-model',
      temperature: 0.7,
    },
  ],
  aiDefaultProviderId: 'demo-local',
};

beforeEach(() => {
  useAiStore.getState().reset();
});

describe('useAiStore (S12)', () => {
  it('runs a request and stores the suggestions', async () => {
    const backend = new MockBackend({ settings: ENABLED });
    await useAiStore.getState().run(backend, request());
    const state = useAiStore.getState();
    expect(state.status).toBe('done');
    expect(state.suggestions.length).toBeGreaterThan(0);
    expect(state.partialText).toContain('suggestions');
    expect(state.lastRequest?.requestId).toBeTruthy();
  });

  it('ends as cancelled (not error) when the user cancels', async () => {
    const backend = new MockBackend({
      settings: ENABLED,
      onAiRun: (_request, onDelta, signal) =>
        new Promise<AiSuggestion[]>((_resolve, reject) => {
          onDelta?.('{"sug');
          const timer = setInterval(() => {
            if (signal?.cancelled) {
              clearInterval(timer);
              reject(Object.assign(new Error('cancelled'), { code: 'cancelled' }));
            }
          }, 5);
        }),
    });
    const running = useAiStore.getState().run(backend, request());
    // Let the run start, then cancel like the Esc key / Abbrechen button.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(useAiStore.getState().status).toBe('running');
    await useAiStore.getState().cancel(backend);
    // The mock notices the signal via aiCancel and rejects as cancelled.
    const requestId = useAiStore.getState().requestId;
    if (requestId) await backend.aiCancel(requestId);
    await running;
    const state = useAiStore.getState();
    expect(state.status).toBe('idle');
    expect(state.cancelled).toBe(true);
    expect(state.error).toBeNull();
  });

  it('stores provider errors for display', async () => {
    const backend = new MockBackend({
      settings: ENABLED,
      onAiRun: () => Promise.reject(Object.assign(new Error('nope'), { code: 'aiOffline' })),
    });
    await useAiStore.getState().run(backend, request());
    const state = useAiStore.getState();
    expect(state.status).toBe('error');
    expect(state.error).toMatchObject({ code: 'aiOffline' });
  });

  it('ignores a second run while one is running', async () => {
    let calls = 0;
    const backend = new MockBackend({
      settings: ENABLED,
      onAiRun: async () => {
        calls += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return [];
      },
    });
    const first = useAiStore.getState().run(backend, request());
    await useAiStore.getState().run(backend, request());
    await first;
    expect(calls).toBe(1);
  });
});
