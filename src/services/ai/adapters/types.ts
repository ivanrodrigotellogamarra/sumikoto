import type { AiConfig, AiProviderId, AiThinkingLevel } from '../../../types/app';
import {
  AI_PROVIDER_PRESETS,
  sanitizeApiKeyInput,
  type AiProviderPreset,
  type AiUsageReport,
} from '../presets';
import {
  collectTutorImages,
  getOptimalSampling,
  getThinkingTokenBudget,
  getThinkingTimeoutMs,
} from '../thinking';
import { extractLocalPortFromUrl } from '../transport';

export interface AiChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CallTutorParams {
  systemPrompt: string;
  messages: AiChatTurn[];
  audioBase64?: string;
  audioMimeType?: string;
  imageBase64?: string;
  imageMimeType?: string;
  images?: { base64: string; mimeType?: string }[];
  onVisionUnsupported?: () => void;
  onUsage?: (usage: AiUsageReport) => void;
  onModelResolved?: (info: { provider: AiProviderId; model: string; switched: boolean }) => void;
  interactionKind?: 'chat' | 'call' | 'reading';
  thinkingLevelOverride?: AiThinkingLevel;
  maxTokensOverride?: number;
  temperatureOverride?: number;
  timeoutMsOverride?: number;
}

export interface StreamTutorParams extends CallTutorParams {
  interactionKind?: 'chat' | 'call' | 'reading';
  thinkingLevelOverride?: AiThinkingLevel;
  maxTokensOverride?: number;
  temperatureOverride?: number;
  timeoutMsOverride?: number;
}

export interface StreamTutorCallbacks {
  onToken: (delta: string, fullText: string) => void;
  onUsage?: (usage: AiUsageReport) => void;
  onFinishReason?: (reason: 'stop' | 'length' | 'other') => void;
  onModelResolved?: (info: { provider: AiProviderId; model: string; switched: boolean }) => void;
  signal?: AbortSignal;
}

export interface AiConnectionTestResult {
  ok: boolean;
  message: string;
  models?: string[];
}

export type AiProtocol = 'gemini' | 'anthropic' | 'ollama' | 'openai_compatible';

export interface AiProviderAdapter {
  readonly protocol: AiProtocol;
  callTutor(config: AiConfig, params: CallTutorParams): Promise<string>;
  streamTutor(
    config: AiConfig,
    params: StreamTutorParams,
    callbacks: StreamTutorCallbacks,
  ): Promise<string>;
  testConnection(config: AiConfig): Promise<AiConnectionTestResult>;
}

export interface ResolvedTutorContext {
  preset: AiProviderPreset;
  base: string;
  key: string;
  model: string;
  kind: 'chat' | 'call' | 'reading';
  level: AiThinkingLevel;
  maxTokens: number;
  sampling: { temperature: number; top_p: number };
  temperature: number;
  reqTimeoutMs: number;
  callImages: { base64: string; mimeType: string }[];
  hasImage: boolean;
}

export function resolveTutorContext(
  config: AiConfig,
  params: CallTutorParams,
  defaultKind: 'chat' | 'call' | 'reading',
): ResolvedTutorContext {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = sanitizeApiKeyInput(config.apiKey || config.apiKeysByProvider?.[config.provider]);
  const model = config.model.trim() || preset.defaultModel;
  const kind = params.interactionKind ?? defaultKind;
  const level: AiThinkingLevel = params.thinkingLevelOverride ?? config.thinkingLevel ?? 'low';
  const maxTokens = params.maxTokensOverride ?? getThinkingTokenBudget(level, kind);
  const sampling = getOptimalSampling(level);
  const temperature = params.temperatureOverride ?? sampling.temperature;
  const reqTimeoutMs = params.timeoutMsOverride ?? getThinkingTimeoutMs(level, preset.isLocal);
  const callImages = collectTutorImages(params);
  const hasImage = callImages.length > 0;
  return {
    preset,
    base,
    key,
    model,
    kind,
    level,
    maxTokens,
    sampling,
    temperature,
    reqTimeoutMs,
    callImages,
    hasImage,
  };
}

export function friendlyConnectionError(
  preset: AiProviderPreset,
  base: string,
  status: number,
  fallback: string,
): string {
  if (status === 401 || status === 403) {
    return `La clave de ${preset.name} no es válida o no tiene permiso. Revísala o genera una nueva.`;
  }
  if (status === 429) {
    return `${preset.name} alcanzó su límite temporal de peticiones. Espera un momento o revisa tu cuota.`;
  }
  if (status === 404) {
    return `No se encontró la dirección o el modelo en ${preset.name}.`;
  }
  if (status === 0) {
    const port = extractLocalPortFromUrl(base);
    return preset.isLocal
      ? `No se detectó ${preset.name}${port ? ` en el puerto ${port}` : ''}. Verifica que el servidor local esté iniciado y revisa el puerto configurado.`
      : `Sin conexión con ${preset.name}. Revisa tu internet o firewall.`;
  }
  return fallback;
}
