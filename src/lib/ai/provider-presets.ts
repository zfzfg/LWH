import type { AiProviderConfig, AiProviderKind } from '@/lib/backend/types';

/** Preset base URLs and key requirements per provider family (plan S12). */
export const AI_PROVIDER_PRESETS: Record<AiProviderKind, { baseUrl: string; needsKey: boolean }> = {
  openai: { baseUrl: 'https://api.openai.com/v1', needsKey: true },
  anthropic: { baseUrl: 'https://api.anthropic.com', needsKey: true },
  gemini: { baseUrl: 'https://generativelanguage.googleapis.com', needsKey: true },
  // Ollama's OpenAI-compatible API on the same machine (plan S12 default).
  openaiCompatible: { baseUrl: 'http://localhost:11434/v1', needsKey: false },
};

export const AI_PROVIDER_KINDS: readonly AiProviderKind[] = [
  'openai',
  'anthropic',
  'gemini',
  'openaiCompatible',
];

/** Random stable provider id (`crypto.randomUUID` with a fallback). */
export function createProviderId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `provider-${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A fresh provider config of `kind` with the preset base URL. */
export function newAiProvider(kind: AiProviderKind): AiProviderConfig {
  return {
    id: createProviderId(),
    kind,
    name: '',
    baseUrl: AI_PROVIDER_PRESETS[kind].baseUrl,
    model: '',
    temperature: 0.7,
  };
}

/** Host shown in the privacy hint of the AI tab (never the full URL path). */
export function providerHost(config: AiProviderConfig): string {
  const base = config.baseUrl.trim() || AI_PROVIDER_PRESETS[config.kind].baseUrl;
  try {
    return new URL(base).host;
  } catch {
    return base;
  }
}
