import { describe, expect, it } from 'vitest';
import type { AiProviderConfig } from '@/lib/backend/types';
import {
  AI_PROVIDER_TEMPLATES,
  aiProviderTemplate,
  newAiProviderFromTemplate,
  providerTemperatureSupported,
} from './provider-presets';

function config(partial: Partial<AiProviderConfig>): AiProviderConfig {
  return {
    id: 'p1',
    kind: 'openai',
    name: '',
    baseUrl: '',
    model: '',
    temperature: 0.7,
    ...partial,
  };
}

describe('AI provider templates (S14d)', () => {
  it('offers the named services with the template base URLs', () => {
    const byId = Object.fromEntries(AI_PROVIDER_TEMPLATES.map((t) => [t.id, t]));
    expect(byId.openai).toMatchObject({ kind: 'openai', baseUrl: 'https://api.openai.com/v1' });
    expect(byId.zai).toMatchObject({
      kind: 'openaiCompatible',
      baseUrl: 'https://api.z.ai/api/paas/v4',
    });
    expect(byId.experiential).toMatchObject({
      baseUrl: 'https://api.experientiallabs.ai/v1',
    });
    expect(byId.muse).toMatchObject({ baseUrl: 'https://api.meta.ai/v1' });
    expect(byId.ollama).toMatchObject({
      baseUrl: 'http://localhost:11434/v1',
      needsKey: false,
    });
    expect(aiProviderTemplate('nope').id).toBe('custom');
  });

  it('creates a provider from a template without presetting a model', () => {
    const provider = newAiProviderFromTemplate('zai');
    expect(provider.kind).toBe('openaiCompatible');
    expect(provider.name).toBe('Z.ai');
    expect(provider.baseUrl).toBe('https://api.z.ai/api/paas/v4');
    expect(provider.model).toBe('');
    expect(provider.id).not.toBe('');
  });

  it('hides temperature for OpenAI reasoning models only', () => {
    expect(providerTemperatureSupported(config({ model: 'gpt-6-luna' }))).toBe(false);
    expect(providerTemperatureSupported(config({ model: 'o3-mini' }))).toBe(false);
    expect(providerTemperatureSupported(config({ model: 'gpt-4o' }))).toBe(true);
    expect(
      providerTemperatureSupported(config({ kind: 'openaiCompatible', model: 'glm-5.3-flash' })),
    ).toBe(true);
  });
});
