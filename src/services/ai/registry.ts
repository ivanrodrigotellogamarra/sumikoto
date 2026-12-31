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
import {
  getProviderApiKey,
  isRateLimitOrQuotaError,
  resolveAutoRouteCandidates,
  type AutoRouteTask,
} from './modelCatalog';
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

function inferAutoRouteTask(config: AiConfig, params: CallTutorParams): AutoRouteTask {
  if (params.imageBase64 || (params.images && params.images.length > 0)) return 'vision';
  const level = params.thinkingLevelOverride ?? config.thinkingLevel;
  if (level === 'high' || level === 'ultra') return 'analysis';
  return 'chat';
}

export async function callAiTutorModel(config: AiConfig, params: CallTutorParams): Promise<string> {
  if (!config.autoRouteEnabled) {
    const preset = AI_PROVIDER_PRESETS[config.provider];
    if (preset.needsApiKey && !getProviderApiKey(config, config.provider)) {
      throw new Error(`Falta configurar la API Key para ${preset.name}.`);
    }
    return getAiProviderAdapter(config.provider).callTutor(config, params);
  }

  const task = inferAutoRouteTask(config, params);
  const candidates = resolveAutoRouteCandidates(config, task).slice(0, 3);
  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const preset = AI_PROVIDER_PRESETS[candidate.provider];
    if (preset.needsApiKey && !getProviderApiKey(candidate, candidate.provider)) continue;
    try {
      return await getAiProviderAdapter(candidate.provider).callTutor(candidate, params);
    } catch (err) {
      lastError = err;
      if (i < candidates.length - 1 && isRateLimitOrQuotaError(err)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('No hay ningún modelo IA conectado disponible para responder.');
}

export async function callAiTutorModelStream(
  config: AiConfig,
  params: StreamTutorParams,
  callbacks: StreamTutorCallbacks,
): Promise<string> {
  if (!config.autoRouteEnabled) {
    const preset = AI_PROVIDER_PRESETS[config.provider];
    if (preset.needsApiKey && !getProviderApiKey(config, config.provider)) {
      throw new Error(`Falta configurar la API Key para ${preset.name}.`);
    }
    return getAiProviderAdapter(config.provider).streamTutor(config, params, callbacks);
  }

  const task = inferAutoRouteTask(config, params);
  const candidates = resolveAutoRouteCandidates(config, task).slice(0, 3);
  let lastError: unknown;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const preset = AI_PROVIDER_PRESETS[candidate.provider];
    if (preset.needsApiKey && !getProviderApiKey(candidate, candidate.provider)) continue;
    let emitted = false;
    try {
      return await getAiProviderAdapter(candidate.provider).streamTutor(candidate, params, {
        ...callbacks,
        onToken: (delta, fullText) => {
          emitted = true;
          callbacks.onToken(delta, fullText);
        },
      });
    } catch (err) {
      lastError = err;
      if (!emitted && i < candidates.length - 1 && isRateLimitOrQuotaError(err)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('No hay ningún modelo IA conectado disponible para responder.');
}

export async function testAiConnection(config: AiConfig): Promise<AiConnectionTestResult> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  if (preset.needsApiKey && !getProviderApiKey(config, config.provider)) {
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
