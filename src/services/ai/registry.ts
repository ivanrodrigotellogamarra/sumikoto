import type { AiConfig, AiProviderId } from '../../types/app';
import { anthropicAdapter } from './adapters/anthropicAdapter';
import { geminiAdapter, resetGeminiThinkingCache } from './adapters/geminiAdapter';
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

const modelCooldownUntil = new Map<string, number>();
const providerCooldownUntil = new Map<string, number>();

export function clearAutoRouteHealthCache(): void {
  modelCooldownUntil.clear();
  providerCooldownUntil.clear();
}

function getAutoRouteProviderKey(cfg: AiConfig): string {
  return `${cfg.provider}:${cfg.activeCustomProviderId || ''}`;
}

function getAutoRouteModelKey(cfg: AiConfig): string {
  return `${cfg.provider}:${cfg.activeCustomProviderId || ''}:${cfg.model}`;
}

function recordAutoRouteFailure(candidate: AiConfig, err: unknown): void {
  const now = Date.now();
  const msg = err instanceof Error ? err.message : String(err || '');
  if (isProviderWideAuthOrNetworkError(err)) {
    providerCooldownUntil.set(getAutoRouteProviderKey(candidate), now + 5 * 60_000);
    return;
  }
  if (/\b404\b|not\s*found|no se encontr[oó]/i.test(msg)) {
    modelCooldownUntil.set(getAutoRouteModelKey(candidate), now + 10 * 60_000);
    return;
  }
  modelCooldownUntil.set(getAutoRouteModelKey(candidate), now + 60_000);
}

function clearAutoRouteCooldown(candidate: AiConfig): void {
  modelCooldownUntil.delete(getAutoRouteModelKey(candidate));
  providerCooldownUntil.delete(getAutoRouteProviderKey(candidate));
}

function orderCandidatesByHealth(candidates: AiConfig[]): AiConfig[] {
  const now = Date.now();
  const healthy: AiConfig[] = [];
  const cooledDown: AiConfig[] = [];
  for (const c of candidates) {
    const pUntil = providerCooldownUntil.get(getAutoRouteProviderKey(c)) ?? 0;
    const mUntil = modelCooldownUntil.get(getAutoRouteModelKey(c)) ?? 0;
    if (pUntil > now || mUntil > now) {
      cooledDown.push(c);
    } else {
      healthy.push(c);
    }
  }
  return healthy.length > 0 ? [...healthy, ...cooledDown] : candidates;
}

export function resetAiProviderRegistry(): void {
  activeRegistry = { ...DEFAULT_ADAPTERS };
  clearAutoRouteHealthCache();
  resetGeminiThinkingCache();
}

const MAX_AUTO_ROUTE_ATTEMPTS = 8;

const CODE_TASK_RE =
  /```|\b(c[oó]digo|code|script|funci[oó]n|function|programa|python|javascript|typescript|java|rust|html|css|sql|bug|debug|regex|algoritmo|compila|refactor)\b/i;

const ANALYSIS_TASK_RE =
  /\b(analiza|an[aá]lisis|explica\s+(?:a\s+fondo|con\s+detalle|en\s+detalle)|paso\s+a\s+paso|diferencia(?:s)?\s+entre|compara|comparaci[oó]n|desglosa|profundiza|por\s+qu[eé]\s+se\s+usa|matices)\b/i;

export function inferAutoRouteTask(config: AiConfig, params: CallTutorParams): AutoRouteTask {
  if (params.imageBase64 || (params.images && params.images.length > 0) || params.audioBase64) {
    return 'vision';
  }
  const lastUserRaw = [...params.messages].reverse().find((m) => m.role === 'user')?.text ?? '';
  const cleanUserText = lastUserRaw.replace(/\n*\[[^\]]{4,}\]\s*$/g, '').trim();
  const level = params.thinkingLevelOverride ?? config.thinkingLevel;

  if (CODE_TASK_RE.test(cleanUserText)) return 'code';
  if (
    level === 'high' ||
    level === 'ultra' ||
    cleanUserText.length >= 180 ||
    ANALYSIS_TASK_RE.test(cleanUserText)
  ) {
    return 'analysis';
  }
  if (level === 'low' && (cleanUserText.length <= 65 || params.interactionKind === 'call')) {
    return 'fast';
  }
  return 'chat';
}

export function isProviderWideAuthOrNetworkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b(401|403|unauthorized|forbidden|invalid[_\s-]*api[_\s-]*key|api key not valid|missing authentication|networkerror|failed to fetch|econnrefused|enotfound|eai_again|etimedout|socket hang up|sin conexi[oó]n)\b/i.test(
    msg,
  );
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
  const candidates = orderCandidatesByHealth(resolveAutoRouteCandidates(config, task));
  const failedProviders = new Set<string>();
  let lastError: unknown;
  let attempts = 0;

  for (const candidate of candidates) {
    if (attempts >= MAX_AUTO_ROUTE_ATTEMPTS) break;
    const providerKey = getAutoRouteProviderKey(candidate);
    if (failedProviders.has(providerKey)) continue;
    const preset = AI_PROVIDER_PRESETS[candidate.provider];
    if (preset.needsApiKey && !getProviderApiKey(candidate, candidate.provider)) continue;

    attempts += 1;
    try {
      const reply = await getAiProviderAdapter(candidate.provider).callTutor(candidate, params);
      clearAutoRouteCooldown(candidate);
      params.onModelResolved?.({
        provider: candidate.provider,
        model: candidate.model,
        switched: attempts > 1,
      });
      return reply;
    } catch (err) {
      lastError = err;
      recordAutoRouteFailure(candidate, err);
      if (isProviderWideAuthOrNetworkError(err)) {
        failedProviders.add(providerKey);
      }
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
  const level = params.thinkingLevelOverride ?? config.thinkingLevel;
  const allCandidates = orderCandidatesByHealth(
    resolveAutoRouteCandidates(config, task).filter((candidate) => {
      const preset = AI_PROVIDER_PRESETS[candidate.provider];
      return !preset.needsApiKey || Boolean(getProviderApiKey(candidate, candidate.provider));
    }),
  );
  const failedProviders = new Set<string>();
  let lastError: unknown;
  let attempts = 0;

  for (let i = 0; i < allCandidates.length; i += 1) {
    if (attempts >= MAX_AUTO_ROUTE_ATTEMPTS) break;
    if (callbacks.signal?.aborted) break;
    const candidate = allCandidates[i];
    const providerKey = getAutoRouteProviderKey(candidate);
    if (failedProviders.has(providerKey)) continue;

    const hasMoreCandidates =
      attempts + 1 < MAX_AUTO_ROUTE_ATTEMPTS &&
      allCandidates.slice(i + 1).some((c) => !failedProviders.has(getAutoRouteProviderKey(c)));

    attempts += 1;
    let emitted = false;
    let stallTimedOut = false;
    const attemptAbort = new AbortController();
    const onParentAbort = () => attemptAbort.abort();
    if (callbacks.signal) {
      callbacks.signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const stallMs = level === 'low' ? 18000 : 30000;
    let stallTimer: ReturnType<typeof setTimeout> | null =
      hasMoreCandidates && level !== 'ultra'
        ? setTimeout(() => {
            if (!emitted && !callbacks.signal?.aborted) {
              stallTimedOut = true;
              attemptAbort.abort();
            }
          }, stallMs)
        : null;

    const clearStallTimer = () => {
      if (stallTimer !== null) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    try {
      const reply = await getAiProviderAdapter(candidate.provider).streamTutor(candidate, params, {
        ...callbacks,
        signal: attemptAbort.signal,
        onToken: (delta, fullText) => {
          if (!emitted) {
            emitted = true;
            clearStallTimer();
            clearAutoRouteCooldown(candidate);
            callbacks.onModelResolved?.({
              provider: candidate.provider,
              model: candidate.model,
              switched: attempts > 1,
            });
          }
          callbacks.onToken(delta, fullText);
        },
      });
      clearStallTimer();
      if (stallTimedOut && !emitted) {
        throw new Error(`El modelo ${candidate.model} tardó demasiado en responder.`);
      }
      if (!emitted && !callbacks.signal?.aborted && !reply.trim()) {
        throw new Error(`El modelo ${candidate.model} devolvió una respuesta vacía.`);
      }
      if (!emitted && reply.trim()) {
        clearAutoRouteCooldown(candidate);
        callbacks.onModelResolved?.({
          provider: candidate.provider,
          model: candidate.model,
          switched: attempts > 1,
        });
      }
      return reply;
    } catch (err) {
      clearStallTimer();
      lastError = err;
      if (callbacks.signal?.aborted || emitted) {
        throw err;
      }
      recordAutoRouteFailure(candidate, err);
      if (isProviderWideAuthOrNetworkError(err)) {
        failedProviders.add(providerKey);
      }
    } finally {
      clearStallTimer();
      if (callbacks.signal) {
        callbacks.signal.removeEventListener('abort', onParentAbort);
      }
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
