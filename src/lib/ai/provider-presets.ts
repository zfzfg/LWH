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

/**
 * Named provider templates (plan S14d): a starting point for the settings
 * form – kind, display name and base URL. The model stays free text or is
 * picked from the fetched list; `modelHint` is only a placeholder example.
 * Labels live in i18n under `settings.ai.templates.<id>`.
 */
/** Template ids (also the i18n key suffix under `settings.ai.templates`). */
export type AiProviderTemplateId =
  'openai' | 'zai' | 'experiential' | 'muse' | 'anthropic' | 'gemini' | 'ollama' | 'custom';

export interface AiProviderTemplate {
  id: AiProviderTemplateId;
  kind: AiProviderKind;
  name: string;
  baseUrl: string;
  needsKey: boolean;
  /** Example model id shown as the input placeholder (never preset as a value). */
  modelHint: string;
}

const CUSTOM_TEMPLATE: AiProviderTemplate = {
  id: 'custom',
  kind: 'openaiCompatible',
  name: '',
  baseUrl: '',
  needsKey: true,
  modelHint: '',
};

export const AI_PROVIDER_TEMPLATES: readonly AiProviderTemplate[] = [
  {
    id: 'openai',
    kind: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    needsKey: true,
    modelHint: 'gpt-6-luna',
  },
  {
    id: 'zai',
    kind: 'openaiCompatible',
    name: 'Z.ai',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    needsKey: true,
    modelHint: 'glm-5.3-flash',
  },
  {
    id: 'experiential',
    kind: 'openaiCompatible',
    name: 'Experiential Labs',
    baseUrl: 'https://api.experientiallabs.ai/v1',
    needsKey: true,
    modelHint: 'qwen4-35b-a3b-uncensored:free',
  },
  {
    id: 'muse',
    kind: 'openaiCompatible',
    name: 'Muse (Meta)',
    baseUrl: 'https://api.meta.ai/v1',
    needsKey: true,
    modelHint: 'muse-ember-1.1',
  },
  {
    id: 'anthropic',
    kind: 'anthropic',
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    needsKey: true,
    modelHint: 'claude-…',
  },
  {
    id: 'gemini',
    kind: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    needsKey: true,
    modelHint: 'gemini-…',
  },
  {
    id: 'ollama',
    kind: 'openaiCompatible',
    name: 'Ollama (lokal)',
    baseUrl: 'http://localhost:11434/v1',
    needsKey: false,
    modelHint: 'llama3.1',
  },
  CUSTOM_TEMPLATE,
];

/** Looks up a template by id (falls back to the custom template). */
export function aiProviderTemplate(id: string): AiProviderTemplate {
  return AI_PROVIDER_TEMPLATES.find((template) => template.id === id) ?? CUSTOM_TEMPLATE;
}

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

/** A fresh provider config from a named template (S14d). */
export function newAiProviderFromTemplate(templateId: string): AiProviderConfig {
  const template = aiProviderTemplate(templateId);
  return {
    id: createProviderId(),
    kind: template.kind,
    name: template.name,
    baseUrl: template.baseUrl,
    model: '',
    temperature: 0.7,
  };
}

/**
 * Whether the model accepts a `temperature` (mirrors the Rust profile in
 * `ai/profiles.rs`): OpenAI reasoning families reject the parameter, so the
 * settings UI hides the slider and explains instead (S14d).
 */
export function providerTemperatureSupported(config: AiProviderConfig): boolean {
  if (config.kind !== 'openai') return true;
  const model = config.model.trim().toLowerCase();
  return !(
    model.startsWith('o1') ||
    model.startsWith('o3') ||
    model.startsWith('o4') ||
    model.includes('gpt-5') ||
    model.includes('gpt-6')
  );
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
