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
 * Reglas de empresas medianas, pequeñas o alternativas compatibles con OpenAI.
 */
export interface IndieProviderRule {
  id: string;
  name: string;
  baseUrl: string;
  domain: string;
  prefixes: string[];
  pricingHint: 'free' | 'free_tier' | 'paid' | 'local';
  privacyNote: string;
  keyUrl?: string;
  suggestedModels: string[];
  probeWithoutPrefix?: boolean;
}

export const KNOWN_INDIE_PROVIDERS: readonly IndieProviderRule[] = [
  {
    id: 'cerebras',
    name: 'Cerebras',
    baseUrl: 'https://api.cerebras.ai/v1',
    domain: 'cerebras.ai',
    prefixes: ['csk-'],
    pricingHint: 'free_tier',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://cloud.cerebras.ai',
    suggestedModels: ['llama-3.3-70b', 'llama3.1-8b'],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    baseUrl: 'https://api.perplexity.ai',
    domain: 'perplexity.ai',
    prefixes: ['pplx-'],
    pricingHint: 'paid',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://www.perplexity.ai/settings/api',
    suggestedModels: ['sonar', 'sonar-pro', 'sonar-reasoning-pro'],
  },
  {
    id: 'fireworks',
    name: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    domain: 'fireworks.ai',
    prefixes: ['fw_'],
    pricingHint: 'paid',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://fireworks.ai/account/api-keys',
    suggestedModels: ['accounts/fireworks/models/llama-v3p3-70b-instruct'],
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    domain: 'nvidia.com',
    prefixes: ['nvapi-'],
    pricingHint: 'free_tier',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://build.nvidia.com',
    suggestedModels: ['meta/llama-3.3-70b-instruct', 'nvidia/llama-3.1-nemotron-70b-instruct'],
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    baseUrl: 'https://router.huggingface.co/v1',
    domain: 'huggingface.co',
    prefixes: ['hf_'],
    pricingHint: 'free_tier',
    privacyNote: 'Depende del modelo / proveedor',
    keyUrl: 'https://huggingface.co/settings/tokens',
    suggestedModels: ['Qwen/Qwen2.5-72B-Instruct', 'meta-llama/Llama-3.3-70B-Instruct'],
  },
  {
    id: 'together',
    name: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    domain: 'together.xyz',
    prefixes: ['tgp_v1_'],
    pricingHint: 'paid',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://api.together.xyz/settings/api-keys',
    suggestedModels: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'Qwen/Qwen2.5-72B-Instruct-Turbo'],
  },
  {
    id: 'chutes',
    name: 'Chutes AI',
    baseUrl: 'https://llm.chutes.ai/v1',
    domain: 'chutes.ai',
    prefixes: ['cpk_'],
    pricingHint: 'free_tier',
    privacyNote: 'Varía según nodo / API',
    keyUrl: 'https://chutes.ai',
    suggestedModels: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'],
  },
  {
    id: 'sambanova',
    name: 'SambaNova',
    baseUrl: 'https://api.sambanova.ai/v1',
    domain: 'sambanova.ai',
    prefixes: [],
    pricingHint: 'free_tier',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://cloud.sambanova.ai',
    suggestedModels: ['Meta-Llama-3.3-70B-Instruct', 'DeepSeek-R1'],
  },
  {
    id: 'moonshot',
    name: 'Moonshot (Kimi)',
    baseUrl: 'https://api.moonshot.ai/v1',
    domain: 'moonshot.ai',
    prefixes: [],
    pricingHint: 'paid',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://platform.moonshot.ai',
    suggestedModels: ['moonshot-v1-8k', 'kimi-latest'],
    probeWithoutPrefix: true,
  },
  {
    id: 'siliconflow',
    name: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    domain: 'siliconflow.cn',
    prefixes: [],
    pricingHint: 'free_tier',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://cloud.siliconflow.cn',
    suggestedModels: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3'],
    probeWithoutPrefix: true,
  },
  {
    id: 'hyperbolic',
    name: 'Hyperbolic',
    baseUrl: 'https://api.hyperbolic.xyz/v1',
    domain: 'hyperbolic.xyz',
    prefixes: [],
    pricingHint: 'paid',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://app.hyperbolic.xyz',
    suggestedModels: ['meta-llama/Llama-3.3-70B-Instruct'],
  },
  {
    id: 'cohere',
    name: 'Cohere',
    baseUrl: 'https://api.cohere.ai/compatibility/v1',
    domain: 'cohere.com',
    prefixes: [],
    pricingHint: 'free_tier',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://dashboard.cohere.com/api-keys',
    suggestedModels: ['command-a-03-2025', 'command-r-plus'],
  },
  {
    id: 'novita',
    name: 'Novita AI',
    baseUrl: 'https://api.novita.ai/v3/openai',
    domain: 'novita.ai',
    prefixes: [],
    pricingHint: 'paid',
    privacyNote: 'No entrena (API)',
    keyUrl: 'https://novita.ai/settings/key-management',
    suggestedModels: ['meta-llama/llama-3.3-70b-instruct'],
  },
] as const;

export function sanitizeApiKeyInput(rawKey: string | undefined | null): string {
  if (typeof rawKey !== 'string') return '';
  let clean = rawKey.replace(/[\u200B-\u200D\uFEFF\r\n]/g, '').trim();
  if (/^bearer\s+/i.test(clean)) {
    clean = clean.replace(/^bearer\s+/i, '').trim();
  }
  if (
    (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) ||
    (clean.startsWith("'") && clean.endsWith("'") && clean.length >= 2)
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

export function detectIndieProviderFromApiKey(rawKey: string): IndieProviderRule | null {
  const key = sanitizeApiKeyInput(rawKey);
  if (!key) return null;
  for (const rule of KNOWN_INDIE_PROVIDERS) {
    if (rule.prefixes.some((p) => key.startsWith(p))) {
      return rule;
    }
  }
  return null;
}

export function isLocalHostUrl(rawUrl: string): boolean {
  const clean = rawUrl.trim();
  if (!clean) return false;
  try {
    const parsed = new URL(/^[a-z]+:\/\//i.test(clean) ? clean : `http://${clean}`);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
      return true;
    }
    if (host.endsWith('.local')) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
    if (m172) {
      const oct = Number(m172[1]);
      if (oct >= 16 && oct <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function findIndieProviderByDomain(rawUrlOrDomain: string): IndieProviderRule | null {
  const clean = rawUrlOrDomain.trim().toLowerCase();
  if (!clean) return null;
  let host = '';
  try {
    const parsed = new URL(/^[a-z]+:\/\//i.test(clean) ? clean : `https://${clean}`);
    host = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const rule of KNOWN_INDIE_PROVIDERS) {
    if (host === rule.domain || host.endsWith(`.${rule.domain}`) || host.includes(`.${rule.id}.`)) {
      return rule;
    }
    if (rule.id === 'cohere' && (host === 'cohere.ai' || host.endsWith('.cohere.ai'))) {
      return rule;
    }
  }
  return null;
}

export function inferCompanyNameFromUrl(rawUrl: string): string {
  const rule = findIndieProviderByDomain(rawUrl);
  if (rule) return rule.name;
  const clean = rawUrl.trim();
  if (!clean) return 'IA personalizada';
  try {
    const parsed = new URL(/^[a-z]+:\/\//i.test(clean) ? clean : `https://${clean}`);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') {
      return parsed.port ? `Servidor local :${parsed.port}` : 'Servidor local';
    }
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
      return `Servidor LAN ${host}`;
    }
    const stripped = host
      .replace(/^(?:api|llm|inference|integrate\.api|router|cloud|app|www)\./i, '')
      .replace(/\.(?:com|ai|io|dev|net|org|xyz|co|cn|cloud|app|gg|sh|tech|me|local)$/i, '');
    const basePart = stripped.split('.')[0] || host;
    const words = basePart
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
    return words.length > 0 ? words.join(' ') : host;
  } catch {
    return 'IA personalizada';
  }
}

export function normalizeEndpointCandidates(rawUrlOrDomain: string): string[] {
  const clean = rawUrlOrDomain.trim().replace(/\s+/g, '');
  if (!clean) return [];

  const matchedRule = findIndieProviderByDomain(clean);
  const hasExplicitScheme = /^https?:\/\//i.test(clean);
  const hasPath = hasExplicitScheme
    ? (() => {
        try {
          const u = new URL(clean);
          return Boolean(u.pathname && u.pathname !== '/');
        } catch {
          return false;
        }
      })()
    : clean.includes('/');

  if (matchedRule && !hasPath) {
    return [matchedRule.baseUrl];
  }

  const stripApiSuffix = (url: string) =>
    url
      .replace(/\/+$/, '')
      .replace(/\/(?:chat\/completions|completions|models|api\/tags)$/i, '')
      .replace(/\/+$/, '');

  const out: string[] = [];
  const push = (val: string) => {
    const trimmed = stripApiSuffix(val);
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  };

  if (hasExplicitScheme) {
    push(clean);
    if (!hasPath) {
      push(`${stripApiSuffix(clean)}/v1`);
    }
    return out;
  }

  if (isLocalHostUrl(clean)) {
    const base = `http://${stripApiSuffix(clean)}`;
    if (!hasPath) {
      push(`${base}/v1`);
      push(base);
    } else {
      push(base);
    }
    return out;
  }

  const hostOnly = clean.split('/')[0].toLowerCase();
  if (hasPath) {
    push(`https://${clean}`);
    return out;
  }

  if (hostOnly.startsWith('api.') || hostOnly.startsWith('llm.') || hostOnly.startsWith('router.')) {
    push(`https://${hostOnly}/v1`);
    push(`https://${hostOnly}`);
  } else {
    push(`https://api.${hostOnly}/v1`);
    push(`https://${hostOnly}/v1`);
    push(`https://api.${hostOnly}`);
    push(`https://${hostOnly}`);
  }
  return out;
}

/**
 * Detección universal del proveedor por prefijo de API Key (detección automática multi-proveedor).
 */
export function detectProviderFromApiKey(rawKey: string): AiProviderId | null {
  const key = sanitizeApiKeyInput(rawKey);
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
  const effectiveKey = sanitizeApiKeyInput(
    config.apiKey || config.apiKeysByProvider?.[config.provider],
  );
  return Boolean(effectiveKey && config.model.trim());
}
