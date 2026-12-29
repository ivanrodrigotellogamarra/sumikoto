import type { AiConfig, AiProviderId } from '../../types/app';
import { anthropicAdapter } from './adapters/anthropicAdapter';
import { geminiAdapter } from './adapters/geminiAdapter';
import { ollamaAdapter } from './adapters/ollamaAdapter';
import { openAiCompatibleAdapter } from './adapters/openAiCompatibleAdapter';
import type {
  AiConnectionTestResult,
  AiProviderAdapter,
  CallTutorParams,
  StreamTutorCallbacks,
  StreamTutorParams,
} from './adapters/types';
import { AI_PROVIDER_PRESETS, isAiConfigReady } from './presets';
import { aiRequest } from './transport';

const DEFAULT_ADAPTERS: Record<AiProviderId, AiProviderAdapter> = {
  gemini: geminiAdapter,
  openai: openAiCompatibleAdapter,
  openrouter: openAiCompatibleAdapter,
  groq: openAiCompatibleAdapter,
  anthropic: anthropicAdapter,
  deepseek: openAiCompatibleAdapter,
  xai: openAiCompatibleAdapter,
  mistral: openAiCompatibleAdapter,
  ollama: ollamaAdapter,
  lmstudio: openAiCompatibleAdapter,
  custom: openAiCompatibleAdapter,
};

let activeRegistry: Record<AiProviderId, AiProviderAdapter> = { ...DEFAULT_ADAPTERS };

export function registerAiProviderAdapter(
  provider: AiProviderId,
  adapter: AiProviderAdapter,
): void {
  activeRegistry = { ...activeRegistry, [provider]: adapter };
}

export function getAiProviderAdapter(provider: AiProviderId): AiProviderAdapter {
  return activeRegistry[provider] ?? openAiCompatibleAdapter;
}

export function resetAiProviderRegistry(): void {
  activeRegistry = { ...DEFAULT_ADAPTERS };
}

export async function callAiTutorModel(config: AiConfig, params: CallTutorParams): Promise<string> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  if (preset.needsApiKey && !config.apiKey.trim()) {
    throw new Error(`Falta configurar la API Key para ${preset.name}.`);
  }
  return getAiProviderAdapter(config.provider).callTutor(config, params);
}

export async function callAiTutorModelStream(
  config: AiConfig,
  params: StreamTutorParams,
  callbacks: StreamTutorCallbacks,
): Promise<string> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  if (preset.needsApiKey && !config.apiKey.trim()) {
    throw new Error(`Falta configurar la API Key para ${preset.name}.`);
  }
  return getAiProviderAdapter(config.provider).streamTutor(config, params, callbacks);
}

export async function testAiConnection(config: AiConfig): Promise<AiConnectionTestResult> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  if (preset.needsApiKey && !config.apiKey.trim()) {
    return {
      ok: false,
      message: `Primero pega tu clave de ${preset.name} (o elige «IA en tu PC» si prefieres usarla gratis sin clave).`,
    };
  }
  return getAiProviderAdapter(config.provider).testConnection(config);
}

const warmedLocalSignatures = new Set<string>();

/**
 * Pre-calienta el KV-cache de LM Studio / Ollama en segundo plano enviando solo el
 * prompt del sistema congelado (`max_tokens: 1`) para que el primer turno responda al instante.
 */
export function warmLocalAiPrefix(config: AiConfig, systemPrompt: string): void {
  if (config.provider !== 'lmstudio' && config.provider !== 'ollama') return;
  if (!isAiConfigReady(config) || !systemPrompt.trim()) return;
  const sig = `${config.provider}|${config.baseUrl}|${config.model}|${systemPrompt.length}|${systemPrompt.slice(0, 80)}`;
  if (warmedLocalSignatures.has(sig)) return;
  warmedLocalSignatures.add(sig);

  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const model = config.model.trim() || preset.defaultModel;

  if (config.provider === 'ollama') {
    void aiRequest({
      url: `${base}/api/chat`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        keep_alive: '15m',
        options: { num_predict: 1 },
        messages: [{ role: 'system', content: systemPrompt }],
      }),
      timeoutMs: 12000,
    }).catch(() => {});
    return;
  }

  void aiRequest({
    url: `${base}/chat/completions`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      max_tokens: 1,
      reasoning_effort: 'none',
      messages: [{ role: 'system', content: systemPrompt }],
    }),
    timeoutMs: 12000,
  }).catch(() => {});
}
