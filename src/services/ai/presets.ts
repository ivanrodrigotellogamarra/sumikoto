import type { AiConfig, AiProviderId } from '../../types/app';

export interface AiUsageReport {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  providerCostUsd?: number;
}

export interface AiProviderPreset {
  id: AiProviderId;
  name: string;
  baseUrl: string;
  defaultModel: string;
  needsApiKey: boolean;
  isLocal: boolean;
  keyHint: string;
  keyUrl?: string;
  quickGuideEs?: string;
  suggestedModels: string[];
}

export const AI_PROVIDER_PRESETS: Record<AiProviderId, AiProviderPreset> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'AIza...',
    keyUrl: 'https://aistudio.google.com/apikey',
    quickGuideEs:
      'Crea una clave gratis en Google AI Studio, cópiala y pégala abajo. Incluye voz y oído real en japonés.',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'],
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'sk-proj-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    quickGuideEs:
      'Genera una clave en OpenAI Platform. Compatible con Whisper para transcribir tu voz.',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'sk-or-v1-...',
    keyUrl: 'https://openrouter.ai/keys',
    quickGuideEs:
      'Una sola clave para usar varios modelos, incluidos gratuitos como openrouter/free.',
    suggestedModels: [
      'google/gemini-2.5-flash',
      'openai/gpt-4o-mini',
      'anthropic/claude-3.5-haiku',
      'openrouter/free',
    ],
  },
  groq: {
    id: 'groq',
    name: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'gsk_...',
    keyUrl: 'https://console.groq.com/keys',
    quickGuideEs: 'Muy rápido y con capa gratuita. También incluye Whisper para voz.',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'sk-ant-...',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    quickGuideEs: 'Excelente para explicaciones naturales de gramática japonesa.',
    suggestedModels: ['claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest'],
  },
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'sk-...',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    quickGuideEs: 'Modelo económico con muy buen nivel de japonés.',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
  },
  xai: {
    id: 'xai',
    name: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-2-latest',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'xai-...',
    keyUrl: 'https://console.x.ai',
    quickGuideEs: 'Crea una clave en la consola de xAI.',
    suggestedModels: ['grok-2-latest', 'grok-3-mini'],
  },
  mistral: {
    id: 'mistral',
    name: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    needsApiKey: true,
    isLocal: false,
    keyHint: 'clave Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    quickGuideEs: 'Crea una clave en la consola de Mistral AI.',
    suggestedModels: ['mistral-small-latest', 'mistral-large-latest'],
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Local)',
    baseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:7b',
    needsApiKey: false,
    isLocal: true,
    keyHint: 'No requiere API Key',
    keyUrl: 'https://ollama.com/download',
    quickGuideEs: 'Corre 100 % en tu PC, gratis y sin enviar datos a internet.',
    suggestedModels: ['qwen2.5:7b', 'gemma3:4b', 'llama3.2:3b'],
  },
  lmstudio: {
    id: 'lmstudio',
    name: 'LM Studio (Local)',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    needsApiKey: false,
    isLocal: true,
    keyHint: 'No requiere API Key',
    keyUrl: 'https://lmstudio.ai',
    quickGuideEs: 'Abre LM Studio, carga un modelo y activa el servidor local.',
    suggestedModels: ['local-model'],
  },
  custom: {
    id: 'custom',
    name: 'API compatible OpenAI',
    baseUrl: 'http://127.0.0.1:8000/v1',
    defaultModel: 'gpt-4o-mini',
    needsApiKey: false,
    isLocal: false,
    keyHint: 'Opcional según tu servidor',
    quickGuideEs: 'Conecta cualquier servidor compatible con /chat/completions.',
    suggestedModels: [],
  },
};

export const GEMINI_TTS_VOICES = [
  { id: 'Kore', label: 'Kore (Clara y natural)' },
  { id: 'Aoede', label: 'Aoede (Cálida expresiva)' },
  { id: 'Puck', label: 'Puck (Conversacional)' },
  { id: 'Charon', label: 'Charon (Grave serena)' },
  { id: 'Fenrir', label: 'Fenrir (Profunda)' },
] as const;

export const OPENAI_TTS_VOICES = [
  { id: 'coral', label: 'Coral (Cálida multilingüe)' },
  { id: 'nova', label: 'Nova (Expresiva natural)' },
  { id: 'sage', label: 'Sage (Narradora serena)' },
  { id: 'onyx', label: 'Onyx (Grave)' },
] as const;

/**
 * Detección universal del proveedor por prefijo de API Key (arquitectura inspirada en Aura).
 */
export function detectProviderFromApiKey(rawKey: string): AiProviderId | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (key.startsWith('sk-or-v1-') || key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('xai-')) return 'xai';
  if (key.startsWith('sk-proj-')) return 'openai';
  return null;
}

export function isAiConfigReady(config: AiConfig): boolean {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  if (!preset) return false;
  if (!preset.needsApiKey) return Boolean(config.baseUrl.trim() && config.model.trim());
  return Boolean(config.apiKey.trim() && config.model.trim());
}
