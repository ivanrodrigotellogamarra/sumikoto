import type {
  AiConfig,
  AiFetchPayload,
  AiFetchResult,
  AiLanguageMode,
  AiModelQuotaInfo,
  AiProviderId,
  AiSttQuality,
  AiThinkingLevel,
  AiWebSource,
  SttStreamChunkResult,
  SttTranscribeResult,
} from '../types/app';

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
    quickGuideEs: 'Crea una clave gratis en Google AI Studio, cópiala y pégala abajo. Incluye voz y oído real en japonés.',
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
    quickGuideEs: 'Genera una clave en OpenAI Platform. Compatible con Whisper para transcribir tu voz.',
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
    quickGuideEs: 'Una sola clave para usar varios modelos, incluidos gratuitos como openrouter/free.',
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

async function aiRequest(payload: AiFetchPayload): Promise<AiFetchResult> {
  if (window.sumikotoAPI?.aiFetch) {
    return window.sumikotoAPI.aiFetch(payload);
  }
  // Fallback para modo navegador (Vite dev): URLs locales pasan por /api/local-proxy para evitar errores CORS en consola
  try {
    const method = payload.method === 'GET' ? 'GET' : 'POST';
    const isLocalUrl = extractLocalPortFromUrl(payload.url) !== null;
    if (isLocalUrl && !payload.bodyBase64 && payload.responseType !== 'base64') {
      const proxyRes = await fetch('/api/local-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: payload.url,
          method,
          headers: payload.headers,
          body: payload.body,
          timeoutMs: payload.timeoutMs,
        }),
        signal:
          typeof payload.timeoutMs === 'number' && payload.timeoutMs > 0
            ? AbortSignal.timeout(payload.timeoutMs + 1000)
            : undefined,
      });
      if (proxyRes.ok) {
        return (await proxyRes.json()) as AiFetchResult;
      }
    }
    const body =
      method === 'POST'
        ? payload.bodyBase64
          ? Uint8Array.from(atob(payload.bodyBase64), (c) => c.charCodeAt(0))
          : payload.body
        : undefined;
    const res = await fetch(payload.url, {
      method,
      headers: payload.headers,
      body,
      signal:
        typeof payload.timeoutMs === 'number' && payload.timeoutMs > 0
          ? AbortSignal.timeout(payload.timeoutMs)
          : undefined,
    });
    const contentType = res.headers.get('content-type') || '';
    if (payload.responseType === 'base64') {
      const buf = await res.arrayBuffer();
      let binary = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.byteLength; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        base64: btoa(binary),
        contentType,
      };
    }
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      text,
      contentType,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      statusText: 'NetworkError',
      error: err instanceof Error ? err.message : 'Error de red.',
    };
  }
}

export interface LocalAiDiscovery {
  provider: 'ollama' | 'lmstudio';
  baseUrl: string;
  models: string[];
}

const NON_CHAT_MODEL_RE = /(whisper|tts|embedding|embed|dall-e|moderation)/i;

function extractLocalPortFromUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1' && host !== '[::1]') {
      return null;
    }
    const port = Number(parsed.port);
    return Number.isInteger(port) && port > 0 && port < 65536 ? String(port) : null;
  } catch {
    return null;
  }
}

export async function discoverLocalProviders(
  customBaseUrl?: string,
): Promise<LocalAiDiscovery[]> {
  if (window.sumikotoAPI?.discoverLocalAi) {
    try {
      const desktopFound = await window.sumikotoAPI.discoverLocalAi(customBaseUrl);
      if (Array.isArray(desktopFound)) return desktopFound;
    } catch {
      // Fallback al escaneo HTTP directo
    }
  }

  const lmPorts = new Set<string>(['1234']);
  const ollamaPorts = new Set<string>(['11434']);
  const customPort = extractLocalPortFromUrl(customBaseUrl);
  if (customPort) {
    lmPorts.add(customPort);
    ollamaPorts.add(customPort);
  }

  const probes: Promise<LocalAiDiscovery | null>[] = [];

  for (const port of ollamaPorts) {
    const baseUrl = `http://127.0.0.1:${port}`;
    probes.push(
      aiRequest({
        url: `${baseUrl}/api/tags`,
        method: 'GET',
        timeoutMs: 2500,
      }).then((res) => {
        if (!res.ok || !res.text) return null;
        try {
          const json = JSON.parse(res.text) as { models?: { name?: string }[] };
          if (!Array.isArray(json.models)) return null;
          const models = json.models
            .map((m) => (typeof m.name === 'string' ? m.name.trim() : ''))
            .filter((name) => name && !NON_CHAT_MODEL_RE.test(name));
          return { provider: 'ollama', baseUrl, models };
        } catch {
          return null;
        }
      }),
    );
  }

  for (const port of lmPorts) {
    const baseUrl = `http://127.0.0.1:${port}/v1`;
    probes.push(
      aiRequest({
        url: `${baseUrl}/models`,
        method: 'GET',
        timeoutMs: 2500,
      }).then((res) => {
        if (!res.ok || !res.text) return null;
        try {
          const json = JSON.parse(res.text) as { data?: { id?: string }[] };
          if (!Array.isArray(json.data)) return null;
          const models = json.data
            .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
            .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));
          return { provider: 'lmstudio', baseUrl, models };
        } catch {
          return null;
        }
      }),
    );
  }

  const results = await Promise.all(probes);
  return results.filter((item): item is LocalAiDiscovery => Boolean(item));
}

export async function probeLocalAiHealth(config: AiConfig): Promise<boolean> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset?.baseUrl || '').replace(/\/+$/, '');
  if (!base) return false;
  const isOllama = config.provider === 'ollama';
  const isLocal = Boolean(preset?.isLocal) || extractLocalPortFromUrl(base) !== null;
  if (!isLocal) return true;
  const url = isOllama ? `${base}/api/tags` : `${base}/models`;
  const headers: Record<string, string> = {};
  if (config.apiKey.trim()) {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
  }
  const res = await aiRequest({
    url,
    method: 'GET',
    headers,
    timeoutMs: 2500,
  });
  return Boolean(res.ok);
}

export async function fetchProviderModels(config: AiConfig): Promise<string[]> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = config.apiKey.trim();

  if (config.provider === 'gemini') {
    if (!key) return preset.suggestedModels;
    const res = await aiRequest({
      url: `${base}/models?key=${encodeURIComponent(key)}`,
      method: 'GET',
      timeoutMs: 10000,
    });
    if (!res.ok || !res.text) return preset.suggestedModels;
    try {
      const json = JSON.parse(res.text) as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter((name) => name && !/(embedding|imagen|veo|tts|aqa|lyria)/i.test(name));
      return models.length > 0 ? models.slice(0, 30) : preset.suggestedModels;
    } catch {
      return preset.suggestedModels;
    }
  }

  if (config.provider === 'ollama') {
    const res = await aiRequest({
      url: `${base}/api/tags`,
      method: 'GET',
      timeoutMs: 4000,
    });
    if (!res.ok || !res.text) return preset.suggestedModels;
    try {
      const json = JSON.parse(res.text) as { models?: { name?: string }[] };
      const models = (json.models ?? []).map((m) => m.name || '').filter(Boolean);
      return models.length > 0 ? models : preset.suggestedModels;
    } catch {
      return preset.suggestedModels;
    }
  }

  if (config.provider === 'anthropic') {
    return preset.suggestedModels;
  }

  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await aiRequest({
    url: `${base}/models`,
    method: 'GET',
    headers,
    timeoutMs: 10000,
  });
  if (!res.ok || !res.text) return preset.suggestedModels;
  try {
    const json = JSON.parse(res.text) as { data?: { id?: string }[] };
    const models = (json.data ?? [])
      .map((m) => m.id || '')
      .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));
    return models.length > 0 ? models.slice(0, 40) : preset.suggestedModels;
  } catch {
    return preset.suggestedModels;
  }
}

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
  interactionKind?: 'chat' | 'call' | 'reading';
  thinkingLevelOverride?: AiThinkingLevel;
  maxTokensOverride?: number;
  temperatureOverride?: number;
  timeoutMsOverride?: number;
}

function collectTutorImages(
  params: CallTutorParams,
): { base64: string; mimeType: string }[] {
  const out: { base64: string; mimeType: string }[] = [];
  if (Array.isArray(params.images)) {
    for (const img of params.images) {
      if (img && typeof img.base64 === 'string' && img.base64.trim()) {
        out.push({
          base64: img.base64.trim(),
          mimeType: img.mimeType || 'image/jpeg',
        });
      }
    }
  }
  if (out.length === 0 && params.imageBase64 && params.imageBase64.trim()) {
    out.push({
      base64: params.imageBase64.trim(),
      mimeType: params.imageMimeType || 'image/jpeg',
    });
  }
  return out;
}

function buildMultipartAudioBody(
  audioBase64: string,
  mimeType: string,
  model: string,
): { bodyBase64: string; contentType: string } {
  const boundary = `----SumikotoBoundary${Date.now().toString(36)}`;
  const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('ogg') ? 'ogg' : 'webm';
  const audioBytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
  const enc = new TextEncoder();

  const headerPart = enc.encode(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="model"\r\n\r\n${model}\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="response_format"\r\n\r\nverbose_json\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="audio.${ext}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
  );
  const footerPart = enc.encode(`\r\n--${boundary}--\r\n`);

  const merged = new Uint8Array(headerPart.length + audioBytes.length + footerPart.length);
  merged.set(headerPart, 0);
  merged.set(audioBytes, headerPart.length);
  merged.set(footerPart, headerPart.length + audioBytes.length);

  let binary = '';
  for (let i = 0; i < merged.length; i += 1) {
    binary += String.fromCharCode(merged[i]);
  }
  return {
    bodyBase64: btoa(binary),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

const WHISPER_HALLUCINATION_RE =
  /^(subt[ií]tulos.*|gracias por ver.*|amara\.org|suscr[ií]bete|m[uú]sica|aplausos|risas|thank you for watching.*|thanks for watching.*|ご視聴ありがとう.*|チャンネル登録.*|字幕.*|bye|you|oh|uh|um|ah|hmm)$/i;

export async function warmupLocalStt(): Promise<void> {
  try {
    if (window.sumikotoAPI?.warmupStt) {
      await window.sumikotoAPI.warmupStt();
      return;
    }
    if (typeof fetch !== 'undefined') {
      await fetch('/api/stt-warmup', { method: 'POST' }).catch(() => {});
    }
  } catch {
    // Opcional: si no está instalado faster-whisper no interrumpe la app
  }
}

async function transcribeWithWhisper(
  config: AiConfig,
  audioBase64: string,
  mimeType: string,
): Promise<SttTranscribeResult | null> {
  if (config.provider !== 'openai' && config.provider !== 'groq') return null;
  if (!config.apiKey.trim()) return null;
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const whisperModel = config.provider === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1';
  const { bodyBase64, contentType } = buildMultipartAudioBody(
    audioBase64,
    mimeType,
    whisperModel,
  );
  const res = await aiRequest({
    url: `${base}/audio/transcriptions`,
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey.trim()}`,
      'Content-Type': contentType,
    },
    bodyBase64,
    timeoutMs: 25000,
  });
  if (!res.ok || !res.text) return null;
  try {
    const json = JSON.parse(res.text) as {
      text?: string;
      language?: string;
      segments?: { no_speech_prob?: number; avg_logprob?: number }[];
    };
    const rawText = (typeof json.text === 'string' ? json.text : '')
      .replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const cleaned = rawText.replace(/^[.,;:!?¡¿…\s]+|[.,;:!?¡¿…\s]+$/g, '').trim();
    const langLow = String(json.language || '').toLowerCase();
    const hasKana = /[\u3040-\u30ff]/.test(cleaned);
    const hasWordChar = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9\u3040-\u30ff\u4e00-\u9faf]/.test(cleaned);
    const isLikelyNoise =
      !cleaned ||
      !hasWordChar ||
      WHISPER_HALLUCINATION_RE.test(cleaned) ||
      (Array.isArray(json.segments) &&
        json.segments.length > 0 &&
        json.segments.every((s) => (s.no_speech_prob ?? 0) >= 0.58));

    if (isLikelyNoise) {
      return {
        ok: true,
        text: '',
        language: langLow,
        ignored: true,
        reason: 'no_words',
        engine: 'whisper',
      };
    }

    const isEsOrJa =
      hasKana ||
      langLow.startsWith('es') ||
      langLow.startsWith('spanish') ||
      langLow.startsWith('ja') ||
      langLow.startsWith('japanese');

    if (!isEsOrJa) {
      return {
        ok: true,
        text: '',
        language: langLow,
        ignored: true,
        reason: 'no_es_ja_words',
        engine: 'whisper',
      };
    }

    return {
      ok: true,
      text: rawText,
      language: hasKana || langLow.startsWith('ja') ? 'ja' : 'es',
      ignored: false,
      engine: 'whisper',
    };
  } catch {
    return null;
  }
}

/**
 * Transcribe voz a texto con filtro estricto de solo-palabras (ES / JA):
 * 1) STT local persistente (faster-whisper tiny via Electron IPC o middleware Vite dev).
 * 2) Whisper cloud si el proveedor activo es OpenAI o Groq.
 * 3) null si ninguno está disponible (para permitir fallback multimodal en Gemini).
 */
export async function pushSttStreamChunk(
  pcm16Base64: string,
  hintLang: AiLanguageMode,
  finalize = false,
  channel: 'mic' | 'screen_sub' | 'sys_ref' | 'practice' = 'mic',
): Promise<SttStreamChunkResult | null> {
  try {
    if (window.sumikotoAPI?.sttStreamChunk) {
      const res = await window.sumikotoAPI.sttStreamChunk({
        pcm16Base64,
        hintLang,
        finalize,
        channel,
      });
      if (res && res.ok) return res;
      if (res?.error === 'stt_unavailable') return null;
      // Timeout o error transitorio (p. ej. cambio de modelo): no degradar el oído
      return { ok: true, state: 'idle', word_detected: false };
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/stt-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pcm16Base64, hintLang, finalize, channel }),
        signal: AbortSignal.timeout(channel === 'sys_ref' ? 2500 : 12000),
      });
      if (resp.status === 404 || resp.status === 405) return null;
      if (!resp.ok) return { ok: true, state: 'idle', word_detected: false };
      const json = (await resp.json()) as SttStreamChunkResult;
      if (json && json.ok) return json;
      if (json?.error === 'stt_unavailable') return null;
      return { ok: true, state: 'idle', word_detected: false };
    }
  } catch {
    // Error de red/timeout transitorio: reintentar con el siguiente bloque
    return { ok: true, state: 'idle', word_detected: false };
  }
  return null;
}

export async function resetSttStream(
  channel: 'mic' | 'screen_sub' | 'sys_ref' | 'practice' = 'mic',
): Promise<void> {
  try {
    if (window.sumikotoAPI?.sttStreamReset) {
      await window.sumikotoAPI.sttStreamReset(channel);
      return;
    }
    if (typeof fetch !== 'undefined') {
      await fetch('/api/stt-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel }),
      }).catch(() => {});
    }
  } catch {
    // Opcional
  }
}

export async function configureLocalStt(payload: {
  quality?: AiSttQuality;
  deckWordsJa?: string[];
  hintLang?: AiLanguageMode;
}): Promise<{ ok: boolean; quality?: AiSttQuality; model?: string; error?: string } | null> {
  try {
    if (window.sumikotoAPI?.sttSetConfig) {
      return await window.sumikotoAPI.sttSetConfig(payload);
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/stt-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(180000),
      });
      if (!resp.ok) return null;
      return (await resp.json()) as {
        ok: boolean;
        quality?: AiSttQuality;
        model?: string;
        error?: string;
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function updateLocalSttScreenContext(payload: {
  contextWords?: string[];
  recentLines?: string[];
}): Promise<void> {
  try {
    if (window.sumikotoAPI?.sttSetScreenContext) {
      await window.sumikotoAPI.sttSetScreenContext(payload);
      return;
    }
    if (typeof fetch !== 'undefined') {
      await fetch('/api/stt-screen-context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000),
      }).catch(() => {});
    }
  } catch {
    // Silencioso: no interrumpe la reproducción ni los subtítulos
  }
}

export async function transcribeSpokenAudio(
  config: AiConfig,
  audioBase64: string,
  mimeType: string,
  hintLang?: AiLanguageMode,
  deckWordsJa?: string[],
): Promise<SttTranscribeResult | null> {
  if (!audioBase64) {
    return { ok: true, text: '', ignored: true, reason: 'empty_audio' };
  }
  const effectiveHint = hintLang ?? config.languageMode ?? 'mixed';

  // 1) STT local
  try {
    if (window.sumikotoAPI?.transcribeAudio) {
      const localRes = await window.sumikotoAPI.transcribeAudio({
        audioBase64,
        mimeType,
        hintLang: effectiveHint,
        deckWordsJa,
      });
      if (localRes && localRes.ok) return localRes;
    } else if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64, mimeType, hintLang: effectiveHint, deckWordsJa }),
        signal: AbortSignal.timeout(25000),
      });
      if (resp.ok) {
        const localRes = (await resp.json()) as SttTranscribeResult;
        if (localRes && localRes.ok) return localRes;
      }
    }
  } catch {
    // Continuar al fallback Whisper cloud
  }

  // 2) Whisper cloud (OpenAI / Groq)
  const cloudRes = await transcribeWithWhisper(config, audioBase64, mimeType);
  if (cloudRes) return cloudRes;

  return null;
}

function getThinkingTokenBudget(
  level: AiThinkingLevel,
  kind: 'chat' | 'call' | 'reading',
): number {
  if (level === 'ultra') {
    return kind === 'call' ? 4096 : 8192;
  }
  if (level === 'high') {
    return kind === 'call' ? 2048 : 4096;
  }
  if (level === 'medium') {
    return kind === 'call' ? 1280 : 2048;
  }
  return kind === 'call' ? 640 : 1024;
}

function getThinkingReserveTokens(level: AiThinkingLevel): number {
  if (level === 'ultra') return 4096;
  if (level === 'high') return 2048;
  if (level === 'medium') return 1024;
  return 0;
}

function getThinkingTimeoutMs(_level: AiThinkingLevel, _isLocal: boolean): number {
  // Sin límite de tiempo: la IA puede tardar lo que necesite (horas o días)
  return 0;
}

function getGeminiThinkingConfig(
  model: string,
  level: AiThinkingLevel,
): Record<string, unknown> | null {
  const lowModel = model.toLowerCase();
  if (lowModel.includes('gemini-3')) {
    return { thinkingLevel: level === 'ultra' ? 'high' : level };
  }
  if (lowModel.includes('gemini-2.5')) {
    const isPro = lowModel.includes('pro');
    if (level === 'low') return { thinkingBudget: isPro ? 128 : 0 };
    if (level === 'medium') return { thinkingBudget: 1024 };
    if (level === 'ultra') return { thinkingBudget: 16384 };
    return { thinkingBudget: 4096 };
  }
  return null;
}

function getOpenAiReasoningEffort(
  provider: AiProviderId,
  model: string,
  level: AiThinkingLevel,
): string | null {
  const apiEffort = level === 'ultra' ? 'high' : level;
  if (provider === 'lmstudio' || provider === 'custom') {
    return level === 'low' ? 'none' : apiEffort;
  }
  if (provider === 'openai') {
    return /^(o1|o3|o4|gpt-5)/i.test(model) ? apiEffort : null;
  }
  if (provider === 'openrouter') {
    return apiEffort;
  }
  if (provider === 'groq') {
    return /(deepseek-r1|qwq|qwen3|gpt-oss|reasoning)/i.test(model) ? apiEffort : null;
  }
  if (provider === 'xai') {
    return /(grok-3-mini|grok-4)/i.test(model) ? apiEffort : null;
  }
  if (provider === 'deepseek') {
    return /(reasoner|r1)/i.test(model) ? apiEffort : null;
  }
  return null;
}

function getOptimalSampling(level: AiThinkingLevel): { temperature: number; top_p: number } {
  if (level === 'ultra') return { temperature: 0.4, top_p: 0.92 };
  if (level === 'high') return { temperature: 0.48, top_p: 0.92 };
  if (level === 'medium') return { temperature: 0.45, top_p: 0.92 };
  return { temperature: 0.35, top_p: 0.9 };
}

export async function callAiTutorModel(
  config: AiConfig,
  params: CallTutorParams,
): Promise<string> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = config.apiKey.trim();

  if (preset.needsApiKey && !key) {
    throw new Error(`Falta configurar la API Key para ${preset.name}.`);
  }

  const level: AiThinkingLevel = params.thinkingLevelOverride ?? config.thinkingLevel ?? 'low';
  const maxTokens =
    params.maxTokensOverride ?? getThinkingTokenBudget(level, params.interactionKind ?? 'reading');
  const sampling = getOptimalSampling(level);
  const reqTimeoutMs = params.timeoutMsOverride ?? getThinkingTimeoutMs(level, preset.isLocal);
  const callImages = collectTutorImages(params);
  const hasImage = callImages.length > 0;

  // Google Gemini (soporta audio multimodal e imágenes de pantalla/cámara en inlineData!)
  if (config.provider === 'gemini') {
    const model = config.model.trim() || preset.defaultModel;
    const buildContents = (includeImage: boolean) =>
      params.messages.map((m, idx) => {
        const isLastUser = m.role === 'user' && idx === params.messages.length - 1;
        const isLastUserAudio = isLastUser && Boolean(params.audioBase64);
        const parts: Record<string, unknown>[] = [];
        if (isLastUserAudio && params.audioBase64) {
          parts.push({
            inlineData: {
              mimeType: params.audioMimeType || 'audio/webm',
              data: params.audioBase64,
            },
          });
        }
        if (isLastUser && includeImage && hasImage) {
          for (const img of callImages) {
            parts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.base64,
              },
            });
          }
        }
        parts.push({
          text:
            m.text ||
            (isLastUserAudio
              ? 'Escucha este audio. Si hay palabras en español o japonés, respóndeme según el modo de idioma; si solo hay ruido o sonidos sin palabras, responde exactamente SILENCIO.'
              : ''),
        });
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      });

    const thinkCfg = getGeminiThinkingConfig(model, level);
    const geminiThinkReserve =
      thinkCfg && typeof thinkCfg.thinkingBudget === 'number'
        ? thinkCfg.thinkingBudget
        : 0;
    const attemptGemini = (includeThinking: boolean, includeImage: boolean) => {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.55,
        maxOutputTokens: includeThinking ? maxTokens + geminiThinkReserve : maxTokens,
        responseMimeType: 'application/json',
      };
      if (includeThinking && thinkCfg) {
        generationConfig.thinkingConfig = thinkCfg;
      }
      return aiRequest({
        url: `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: buildContents(includeImage),
          generationConfig,
        }),
        timeoutMs: reqTimeoutMs,
      });
    };

    let res = await attemptGemini(Boolean(thinkCfg), hasImage);
    if (!res.ok && (res.status === 400 || res.status === 422) && thinkCfg) {
      res = await attemptGemini(false, hasImage);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptGemini(false, false);
      if (res.ok) params.onVisionUnsupported?.();
    }

    if (!res.ok) {
      throw new Error(
        res.error || `Gemini respondió ${res.status}: ${(res.text || res.statusText).slice(0, 180)}`,
      );
    }
    const json = JSON.parse(res.text || '{}') as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        totalTokenCount?: number;
      };
    };
    const um = json.usageMetadata;
    if (um && params.onUsage) {
      const inp = Number(um.promptTokenCount) || 0;
      const out = (Number(um.candidatesTokenCount) || 0) + (Number(um.thoughtsTokenCount) || 0);
      const tot = Number(um.totalTokenCount) || inp + out;
      if (tot > 0) params.onUsage({ inputTokens: inp, outputTokens: out, totalTokens: tot });
    }
    const text = json.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Gemini devolvió una respuesta vacía.');
    return text;
  }

  // Anthropic Claude
  if (config.provider === 'anthropic') {
    const model = config.model.trim() || preset.defaultModel;
    const supportsAnthropicThinking =
      level !== 'low' && /(claude-(3-7|sonnet-4|opus-4|haiku-4|4))/i.test(model);
    const thinkingBudget = level === 'ultra' ? 10240 : level === 'high' ? 3072 : 1024;
    const attemptAnthropic = (includeThinking: boolean, includeImage: boolean) => {
      const bodyObj: Record<string, unknown> = {
        model,
        max_tokens: includeThinking
          ? maxTokens + thinkingBudget
          : Math.max(1024, maxTokens),
        system: params.systemPrompt,
        messages: params.messages.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === params.messages.length - 1;
          if (isLastUser && includeImage && hasImage) {
            return {
              role: m.role,
              content: [
                ...callImages.map((img) => ({
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: img.mimeType,
                    data: img.base64,
                  },
                })),
                { type: 'text', text: m.text },
              ],
            };
          }
          return {
            role: m.role,
            content: m.text,
          };
        }),
      };
      if (includeThinking) {
        bodyObj.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
      }
      return aiRequest({
        url: `${base}/messages`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(bodyObj),
        timeoutMs: reqTimeoutMs,
      });
    };
    let res = await attemptAnthropic(supportsAnthropicThinking, hasImage);
    if (!res.ok && (res.status === 400 || res.status === 422) && supportsAnthropicThinking) {
      res = await attemptAnthropic(false, hasImage);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptAnthropic(false, false);
      if (res.ok) params.onVisionUnsupported?.();
    }
    if (!res.ok) {
      throw new Error(
        res.error || `Anthropic respondió ${res.status}: ${(res.text || res.statusText).slice(0, 180)}`,
      );
    }
    const json = JSON.parse(res.text || '{}') as {
      content?: { type?: string; text?: string }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    if (json.usage && params.onUsage) {
      const inp = Number(json.usage.input_tokens) || 0;
      const out = Number(json.usage.output_tokens) || 0;
      if (inp + out > 0) {
        params.onUsage({ inputTokens: inp, outputTokens: out, totalTokens: inp + out });
      }
    }
    const text = (json.content ?? [])
      .filter((c) => c.type !== 'thinking')
      .map((c) => c.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Anthropic devolvió una respuesta vacía.');
    return text;
  }

  // Si hay audio en OpenAI/Groq sin transcripción previa, transcribimos con Whisper
  let messagesToSend = params.messages;
  if (params.audioBase64 && (config.provider === 'openai' || config.provider === 'groq')) {
    const stt = await transcribeWithWhisper(
      config,
      params.audioBase64,
      params.audioMimeType || 'audio/webm',
    );
    if (stt?.ok && stt.text) {
      messagesToSend = params.messages.map((m, idx) =>
        idx === params.messages.length - 1 && m.role === 'user'
          ? {
              ...m,
              text: `${m.text ? `${m.text}\n` : ''}[Audio transcrito del usuario]: ${stt.text}`,
            }
          : m,
      );
    }
  }

  // Ollama nativo
  if (config.provider === 'ollama') {
    const model = config.model.trim() || preset.defaultModel;
    const attemptOllama = (includeThinkFlag: boolean, includeImage: boolean) => {
      const payload: Record<string, unknown> = {
        model,
        stream: false,
        format: 'json',
        options: {
          num_predict:
            includeThinkFlag && level !== 'low'
              ? maxTokens + getThinkingReserveTokens(level)
              : maxTokens,
          temperature: params.temperatureOverride ?? sampling.temperature,
          top_p: sampling.top_p,
        },
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...messagesToSend.map((m, idx) => {
            const isLastUser = m.role === 'user' && idx === messagesToSend.length - 1;
            const msgObj: Record<string, unknown> = { role: m.role, content: m.text };
            if (isLastUser && includeImage && hasImage) {
              msgObj.images = callImages.map((img) => img.base64);
            }
            return msgObj;
          }),
        ],
      };
      if (includeThinkFlag) payload.think = level !== 'low';
      return aiRequest({
        url: `${base}/api/chat`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        timeoutMs: reqTimeoutMs,
      });
    };
    let res = await attemptOllama(true, hasImage);
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptOllama(true, false);
      if (res.ok) params.onVisionUnsupported?.();
    }
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      res = await attemptOllama(false, hasImage);
      if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
        res = await attemptOllama(false, false);
        if (res.ok) params.onVisionUnsupported?.();
      }
    }
    if (!res.ok) {
      throw new Error(
        res.error || `Ollama respondió ${res.status}. Verifica que esté abierto en ${base}.`,
      );
    }
    const json = JSON.parse(res.text || '{}') as {
      message?: { content?: string; thinking?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    if (params.onUsage && (json.prompt_eval_count || json.eval_count)) {
      const inp = Number(json.prompt_eval_count) || 0;
      const out = Number(json.eval_count) || 0;
      if (inp + out > 0) {
        params.onUsage({ inputTokens: inp, outputTokens: out, totalTokens: inp + out });
      }
    }
    const text = json.message?.content?.trim();
    if (!text) throw new Error('Ollama devolvió una respuesta vacía.');
    return text;
  }

  // OpenAI, OpenRouter, Groq, DeepSeek, xAI, Mistral, LM Studio, Custom
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://sumikoto.local';
    headers['X-Title'] = 'SUMIKOTO';
  }
  const model = config.model.trim() || preset.defaultModel;
  const reasoningEffort = getOpenAiReasoningEffort(config.provider, model, level);

  const attemptOpenAi = (includeReasoning: boolean, includeImage: boolean) => {
    const bodyObj: Record<string, unknown> = {
      model,
      temperature: params.temperatureOverride ?? sampling.temperature,
      top_p: sampling.top_p,
      max_tokens:
        includeReasoning && reasoningEffort && reasoningEffort !== 'none'
          ? maxTokens + getThinkingReserveTokens(level)
          : maxTokens,
      messages: [
        { role: 'system', content: params.systemPrompt },
        ...messagesToSend.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === messagesToSend.length - 1;
          if (isLastUser && includeImage && hasImage) {
            return {
              role: m.role,
              content: [
                { type: 'text', text: m.text },
                ...callImages.map((img) => ({
                  type: 'image_url',
                  image_url: {
                    url: `data:${img.mimeType};base64,${img.base64}`,
                  },
                })),
              ],
            };
          }
          return { role: m.role, content: m.text };
        }),
      ],
    };
    if (includeReasoning && reasoningEffort) {
      bodyObj.reasoning_effort = reasoningEffort;
    }
    return aiRequest({
      url: `${base}/chat/completions`,
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
      timeoutMs: reqTimeoutMs,
    });
  };

  let res = await attemptOpenAi(Boolean(reasoningEffort), hasImage);
  if (!res.ok && (res.status === 400 || res.status === 422) && reasoningEffort) {
    res = await attemptOpenAi(false, hasImage);
  }
  if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
    res = await attemptOpenAi(false, false);
    if (res.ok) params.onVisionUnsupported?.();
  }

  if (!res.ok) {
    throw new Error(
      res.error || `${preset.name} respondió ${res.status}: ${(res.text || res.statusText).slice(0, 180)}`,
    );
  }
  const json = JSON.parse(res.text || '{}') as {
    choices?: { message?: { content?: string } }[];
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      cost?: number;
    };
  };
  if (json.usage && params.onUsage) {
    const inp = Number(json.usage.prompt_tokens) || 0;
    const out = Number(json.usage.completion_tokens) || 0;
    const tot = Number(json.usage.total_tokens) || inp + out;
    const providerCostUsd =
      typeof json.usage.cost === 'number' && Number.isFinite(json.usage.cost)
        ? json.usage.cost
        : undefined;
    if (tot > 0) {
      params.onUsage({ inputTokens: inp, outputTokens: out, totalTokens: tot, providerCostUsd });
    }
  }
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error(`${preset.name} devolvió una respuesta vacía.`);
  return text;
}

function wrapPcm16ToWavDataUrl(pcmBase64: string, sampleRate = 24000): string {
  const pcmBytes = Uint8Array.from(atob(pcmBase64), (c) => c.charCodeAt(0));
  const dataSize = pcmBytes.length;
  const wav = new Uint8Array(44 + dataSize);
  const view = new DataView(wav.buffer);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  wav.set(pcmBytes, 44);

  let binary = '';
  for (let i = 0; i < wav.length; i += 1) {
    binary += String.fromCharCode(wav[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Síntesis de voz neural (Gemini TTS / OpenAI TTS / Kokoro Local).
 * Si está en modo `native` o falla, devuelve `null` para usar `soundEngine.speakKana`.
 */
export async function synthesizeAiSpeech(
  config: AiConfig,
  textJa: string,
): Promise<string | null> {
  const cleanText = textJa.trim();
  if (!cleanText || config.voiceProvider === 'native') return null;

  try {
    if (config.voiceProvider === 'kokoro_local') {
      const base = (config.kokoroUrl || 'http://127.0.0.1:8880').replace(/\/+$/, '');
      const res = await aiRequest({
        url: `${base}/v1/audio/speech`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'kokoro',
          voice: 'jf_alpha',
          input: cleanText,
          speed: config.speechRate || 0.95,
        }),
        responseType: 'base64',
        timeoutMs: 0,
      });
      if (!res.ok || !res.base64) return null;
      return `data:${res.contentType || 'audio/mpeg'};base64,${res.base64}`;
    }

    if (config.voiceProvider === 'gemini_tts') {
      const key = config.apiKey.trim();
      if (config.provider !== 'gemini' || !key) return null;
      const res = await aiRequest({
        url: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(key)}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: cleanText }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: config.voiceName || 'Kore' },
              },
            },
          },
        }),
        timeoutMs: 0,
      });
      if (!res.ok || !res.text) return null;
      const json = JSON.parse(res.text) as {
        candidates?: {
          content?: {
            parts?: { inlineData?: { data?: string; mimeType?: string } }[];
          };
        }[];
      };
      const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inline?.data) return null;
      if (inline.mimeType?.includes('wav')) {
        return `data:audio/wav;base64,${inline.data}`;
      }
      return wrapPcm16ToWavDataUrl(inline.data, 24000);
    }

    if (config.voiceProvider === 'openai_tts') {
      const key = config.apiKey.trim();
      if (config.provider !== 'openai' || !key) return null;
      const res = await aiRequest({
        url: 'https://api.openai.com/v1/audio/speech',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          voice: config.voiceName || 'coral',
          input: cleanText,
          speed: config.speechRate || 0.95,
        }),
        responseType: 'base64',
        timeoutMs: 0,
      });
      if (!res.ok || !res.base64) return null;
      return `data:audio/mpeg;base64,${res.base64}`;
    }
  } catch {
    return null;
  }

  return null;
}

export async function testAiConnection(
  config: AiConfig,
): Promise<{ ok: boolean; message: string; models?: string[] }> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = config.apiKey.trim();

  if (preset.needsApiKey && !key) {
    return {
      ok: false,
      message: `Primero pega tu clave de ${preset.name} (o elige «IA en tu PC» si prefieres usarla gratis sin clave).`,
    };
  }

  const friendlyHttpError = (status: number, fallback: string): string => {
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
  };

  try {
    if (config.provider === 'gemini') {
      const res = await aiRequest({
        url: `${base}/models?key=${encodeURIComponent(key)}`,
        method: 'GET',
        timeoutMs: 10000,
      });
      if (!res.ok) {
        return {
          ok: false,
          message: friendlyHttpError(res.status, `Gemini respondió con error (${res.status}).`),
        };
      }
      const json = JSON.parse(res.text || '{}') as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter((name) => name && !/(embedding|imagen|veo|tts|aqa|lyria)/i.test(name))
        .slice(0, 30);
      return {
        ok: true,
        message: `Conectado a Google Gemini (${models.length || preset.suggestedModels.length} modelos listos).`,
        models,
      };
    }

    if (config.provider === 'ollama') {
      const res = await aiRequest({
        url: `${base}/api/tags`,
        method: 'GET',
        timeoutMs: 4000,
      });
      if (!res.ok) {
        return {
          ok: false,
          message: friendlyHttpError(res.status, 'No se pudo conectar con Ollama en tu PC.'),
        };
      }
      const json = JSON.parse(res.text || '{}') as { models?: { name?: string }[] };
      const models = (json.models ?? []).map((m) => m.name || '').filter(Boolean);
      return models.length > 0
        ? {
            ok: true,
            message: `Ollama conectado (${models.length} ${models.length === 1 ? 'modelo descargado' : 'modelos descargados'}).`,
            models,
          }
        : {
            ok: false,
            message: 'Ollama está abierto, pero aún no tiene modelos. Descarga uno (ej. ollama pull qwen2.5:7b).',
            models: [],
          };
    }

    if (config.provider === 'anthropic') {
      const model = config.model.trim() || preset.defaultModel;
      const res = await aiRequest({
        url: `${base}/messages`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1,
          messages: [{ role: 'user', content: 'ok' }],
        }),
        timeoutMs: 12000,
      });
      if (!res.ok) {
        return {
          ok: false,
          message: friendlyHttpError(res.status, `Anthropic respondió con error (${res.status}).`),
        };
      }
      return {
        ok: true,
        message: `Conectado a Anthropic (${model}).`,
        models: preset.suggestedModels,
      };
    }

    const headers: Record<string, string> = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await aiRequest({
      url: `${base}/models`,
      method: 'GET',
      headers,
      timeoutMs: 10000,
    });
    if (!res.ok) {
      return {
        ok: false,
        message: friendlyHttpError(res.status, `${preset.name} respondió con error (${res.status}).`),
      };
    }
    let models: string[] = [];
    try {
      const json = JSON.parse(res.text || '{}') as { data?: { id?: string }[] };
      models = (json.data ?? [])
        .map((m) => m.id || '')
        .filter((id) => id && !NON_CHAT_MODEL_RE.test(id))
        .slice(0, 40);
    } catch {
      models = [];
    }
    return {
      ok: true,
      message: `Conectado a ${preset.name}${models.length > 0 ? ` (${models.length} modelos disponibles).` : '.'}`,
      models,
    };
  } catch {
    return {
      ok: false,
      message: preset.isLocal
        ? `No se detectó ${preset.name} abierto en tu PC.`
        : `No se pudo comprobar la conexión con ${preset.name}.`,
    };
  }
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
  signal?: AbortSignal;
}

async function runRawStream(
  req: {
    url: string;
    headers: Record<string, string>;
    body: string;
    timeoutMs: number;
  },
  onChunk: (rawChunk: string) => void,
  signal?: AbortSignal,
): Promise<{ ok: boolean; status: number; text?: string; error?: string }> {
  if (signal?.aborted) {
    return { ok: true, status: 200 };
  }

  // Escritorio Electron: puente IPC en streaming sin CORS
  if (window.sumikotoAPI?.aiStreamStart && window.sumikotoAPI?.onAiStreamEvent) {
    let activeStreamId = '';
    let unsubscribe: (() => void) | null = null;
    let onAbort: (() => void) | null = null;

    return new Promise((resolve) => {
      let settled = false;
      const done = (result: { ok: boolean; status: number; text?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        if (unsubscribe) unsubscribe();
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        resolve(result);
      };

      unsubscribe = window.sumikotoAPI!.onAiStreamEvent!((evt) => {
        if (!activeStreamId || evt.streamId !== activeStreamId) return;
        if (evt.type === 'chunk' && evt.text) {
          onChunk(evt.text);
        } else if (evt.type === 'end') {
          done({ ok: true, status: 200 });
        } else if (evt.type === 'error') {
          done({ ok: false, status: 0, error: evt.error || 'Error en streaming.' });
        }
      });

      onAbort = () => {
        if (activeStreamId && window.sumikotoAPI?.aiStreamAbort) {
          void window.sumikotoAPI.aiStreamAbort(activeStreamId);
        }
        done({ ok: true, status: 200 });
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      window.sumikotoAPI!
        .aiStreamStart!({
          url: req.url,
          method: 'POST',
          headers: req.headers,
          body: req.body,
          timeoutMs: req.timeoutMs,
        })
        .then((res) => {
          if (!res.ok || !res.streamId) {
            done({
              ok: false,
              status: res.status ?? 0,
              text: res.text,
              error: res.error,
            });
            return;
          }
          activeStreamId = res.streamId;
          if (signal?.aborted && window.sumikotoAPI?.aiStreamAbort) {
            void window.sumikotoAPI.aiStreamAbort(activeStreamId);
            done({ ok: true, status: 200 });
          }
        })
        .catch((err) => {
          done({
            ok: false,
            status: 0,
            error: err instanceof Error ? err.message : 'Error de red.',
          });
        });
    });
  }

  // Fallback navegador (Vite dev) — sin timeout cuando req.timeoutMs <= 0
  const localCtrl = new AbortController();
  const timer = req.timeoutMs > 0 ? window.setTimeout(() => localCtrl.abort(), req.timeoutMs) : null;
  const forwardAbort = () => localCtrl.abort();
  if (signal) signal.addEventListener('abort', forwardAbort, { once: true });

  try {
    const res = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: req.body,
      signal: localCtrl.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, status: res.status, text };
    }
    if (!res.body) {
      const text = await res.text();
      if (text) onChunk(text);
      return { ok: true, status: res.status };
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        const chunkText = decoder.decode(value, { stream: true });
        if (chunkText) onChunk(chunkText);
      }
    }
    const tail = decoder.decode();
    if (tail) onChunk(tail);
    return { ok: true, status: res.status };
  } catch (err) {
    if (localCtrl.signal.aborted && signal?.aborted) {
      return { ok: true, status: 200 };
    }
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Error de red.',
    };
  } finally {
    if (timer !== null) window.clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', forwardAbort);
  }
}

export async function callAiTutorModelStream(
  config: AiConfig,
  params: StreamTutorParams,
  callbacks: StreamTutorCallbacks,
): Promise<string> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const key = config.apiKey.trim();

  if (preset.needsApiKey && !key) {
    throw new Error(`Falta configurar la API Key para ${preset.name}.`);
  }

  const kind = params.interactionKind ?? 'chat';
  const level: AiThinkingLevel = params.thinkingLevelOverride ?? config.thinkingLevel ?? 'low';
  const maxTokens = params.maxTokensOverride ?? getThinkingTokenBudget(level, kind);
  const streamSampling = getOptimalSampling(level);
  const temperature = params.temperatureOverride ?? streamSampling.temperature;
  const reqTimeoutMs = params.timeoutMsOverride ?? getThinkingTimeoutMs(level, preset.isLocal);
  const callImages = collectTutorImages(params);
  const hasImage = callImages.length > 0;
  let fullText = '';
  const emit = (delta: string) => {
    if (!delta) return;
    fullText += delta;
    callbacks.onToken(delta, fullText);
  };

  // ---- Google Gemini (SSE + thinkingConfig según nivel + imágenes opcionales) ----
  if (config.provider === 'gemini') {
    const model = config.model.trim() || preset.defaultModel;
    const buildContents = (includeImage: boolean) =>
      params.messages.map((m, idx) => {
        const isLastUser = m.role === 'user' && idx === params.messages.length - 1;
        const isLastUserAudio = isLastUser && Boolean(params.audioBase64);
        const parts: Record<string, unknown>[] = [];
        if (isLastUserAudio && params.audioBase64) {
          parts.push({
            inlineData: {
              mimeType: params.audioMimeType || 'audio/webm',
              data: params.audioBase64,
            },
          });
        }
        if (isLastUser && includeImage && hasImage) {
          for (const img of callImages) {
            parts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.base64,
              },
            });
          }
        }
        parts.push({
          text:
            m.text ||
            (isLastUserAudio
              ? 'Escucha este audio. Si hay palabras en español o japonés, respóndeme según el modo de idioma; si solo hay ruido o sonidos sin palabras, responde exactamente SILENCIO.'
              : ''),
        });
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
      });

    const thinkCfg = getGeminiThinkingConfig(model, level);
    const geminiThinkReserve =
      thinkCfg && typeof thinkCfg.thinkingBudget === 'number'
        ? thinkCfg.thinkingBudget
        : 0;
    const attemptGeminiStream = async (includeThinking: boolean, includeImage: boolean) => {
      fullText = '';
      let buf = '';
      const genConfig: Record<string, unknown> = {
        temperature,
        maxOutputTokens: includeThinking ? maxTokens + geminiThinkReserve : maxTokens,
        responseMimeType: kind === 'reading' ? 'application/json' : 'text/plain',
      };
      if (includeThinking && thinkCfg) {
        genConfig.thinkingConfig = thinkCfg;
      }

      return runRawStream(
        {
          url: `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: params.systemPrompt }] },
            contents: buildContents(includeImage),
            generationConfig: genConfig,
          }),
          timeoutMs: reqTimeoutMs,
        },
        (chunk) => {
          buf += chunk;
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const json = JSON.parse(payload) as {
                candidates?: {
                  finishReason?: string;
                  content?: { parts?: { text?: string; thought?: boolean }[] };
                }[];
                usageMetadata?: {
                  promptTokenCount?: number;
                  candidatesTokenCount?: number;
                  thoughtsTokenCount?: number;
                  totalTokenCount?: number;
                };
              };
              const fin = json.candidates?.[0]?.finishReason;
              if (fin && callbacks.onFinishReason) {
                callbacks.onFinishReason(
                  fin === 'MAX_TOKENS' ? 'length' : fin === 'STOP' ? 'stop' : 'other',
                );
              }
              const um = json.usageMetadata;
              if (um && callbacks.onUsage) {
                const inp = Number(um.promptTokenCount) || 0;
                const out =
                  (Number(um.candidatesTokenCount) || 0) + (Number(um.thoughtsTokenCount) || 0);
                const tot = Number(um.totalTokenCount) || inp + out;
                if (tot > 0) {
                  callbacks.onUsage({ inputTokens: inp, outputTokens: out, totalTokens: tot });
                }
              }
              const piece = json.candidates?.[0]?.content?.parts
                ?.filter((p) => !p.thought)
                .map((p) => p.text || '')
                .join('');
              if (piece) emit(piece);
            } catch {
              // Ignorar fragmento SSE parcial
            }
          }
        },
        callbacks.signal,
      );
    };

    let res = await attemptGeminiStream(Boolean(thinkCfg), hasImage);
    if (!res.ok && (res.status === 400 || res.status === 422) && thinkCfg) {
      res = await attemptGeminiStream(false, hasImage);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptGeminiStream(false, false);
      if (res.ok) params.onVisionUnsupported?.();
    }

    if (!res.ok) {
      throw new Error(
        res.error || `Gemini respondió ${res.status}: ${(res.text || '').slice(0, 180)}`,
      );
    }
    if (!fullText && !callbacks.signal?.aborted) {
      throw new Error('Gemini devolvió una respuesta vacía.');
    }
    return fullText.trim();
  }

  // ---- Anthropic Claude (SSE) ----
  if (config.provider === 'anthropic') {
    const model = config.model.trim() || preset.defaultModel;
    const supportsAnthropicThinking =
      level !== 'low' && /(claude-(3-7|sonnet-4|opus-4|haiku-4|4))/i.test(model);
    const thinkingBudget = level === 'ultra' ? 10240 : level === 'high' ? 3072 : 1024;
    let anthInputTokens = 0;
    let anthOutputTokens = 0;
    const attemptAnthropicStream = async (includeThinking: boolean, includeImage: boolean) => {
      fullText = '';
      anthInputTokens = 0;
      anthOutputTokens = 0;
      let buf = '';
      const bodyObj: Record<string, unknown> = {
        model,
        max_tokens: includeThinking
          ? maxTokens + thinkingBudget
          : maxTokens,
        stream: true,
        system: params.systemPrompt,
        messages: params.messages.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === params.messages.length - 1;
          if (isLastUser && includeImage && hasImage) {
            return {
              role: m.role,
              content: [
                ...callImages.map((img) => ({
                  type: 'image',
                  source: {
                    type: 'base64',
                    media_type: img.mimeType,
                    data: img.base64,
                  },
                })),
                { type: 'text', text: m.text },
              ],
            };
          }
          return { role: m.role, content: m.text };
        }),
      };
      if (includeThinking) {
        bodyObj.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
      }
      return runRawStream(
        {
          url: `${base}/messages`,
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(bodyObj),
          timeoutMs: reqTimeoutMs,
        },
        (chunk) => {
          buf += chunk;
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === '[DONE]') continue;
            try {
              const json = JSON.parse(payload) as {
                type?: string;
                message?: { usage?: { input_tokens?: number } };
                usage?: { output_tokens?: number };
                delta?: { type?: string; text?: string; stop_reason?: string };
              };
              if (json.type === 'message_delta' && json.delta?.stop_reason && callbacks.onFinishReason) {
                const sr = json.delta.stop_reason;
                callbacks.onFinishReason(
                  sr === 'max_tokens' ? 'length' : sr === 'end_turn' ? 'stop' : 'other',
                );
              }
              if (json.type === 'message_start' && json.message?.usage?.input_tokens) {
                anthInputTokens = Number(json.message.usage.input_tokens) || 0;
              }
              if (json.type === 'message_delta' && json.usage?.output_tokens) {
                anthOutputTokens = Number(json.usage.output_tokens) || 0;
                if (callbacks.onUsage && anthInputTokens + anthOutputTokens > 0) {
                  callbacks.onUsage({
                    inputTokens: anthInputTokens,
                    outputTokens: anthOutputTokens,
                    totalTokens: anthInputTokens + anthOutputTokens,
                  });
                }
              }
              if (
                json.type === 'content_block_delta' &&
                json.delta?.type === 'text_delta' &&
                json.delta?.text
              ) {
                emit(json.delta.text);
              }
            } catch {
              // Ignorar
            }
          }
        },
        callbacks.signal,
      );
    };
    let res = await attemptAnthropicStream(supportsAnthropicThinking, hasImage);
    if (!res.ok && (res.status === 400 || res.status === 422) && supportsAnthropicThinking) {
      res = await attemptAnthropicStream(false, hasImage);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptAnthropicStream(false, false);
      if (res.ok) params.onVisionUnsupported?.();
    }
    if (!res.ok) {
      throw new Error(
        res.error || `Anthropic respondió ${res.status}: ${(res.text || '').slice(0, 180)}`,
      );
    }
    return fullText.trim();
  }

  // Transcripción previa con Whisper para OpenAI / Groq si llega audio
  let messagesToSend = params.messages;
  if (params.audioBase64 && (config.provider === 'openai' || config.provider === 'groq')) {
    const stt = await transcribeWithWhisper(
      config,
      params.audioBase64,
      params.audioMimeType || 'audio/webm',
    );
    if (stt?.ok && stt.text) {
      messagesToSend = params.messages.map((m, idx) =>
        idx === params.messages.length - 1 && m.role === 'user'
          ? {
              ...m,
              text: `${m.text ? `${m.text}\n` : ''}[Audio transcrito del usuario]: ${stt.text}`,
            }
          : m,
      );
    }
  }

  // ---- Ollama nativo (NDJSON streaming + think según nivel + imágenes opcionales) ----
  if (config.provider === 'ollama') {
    const model = config.model.trim() || preset.defaultModel;
    const attemptOllama = async (includeThinkFlag: boolean, includeImage: boolean) => {
      fullText = '';
      let buf = '';
      const payload: Record<string, unknown> = {
        model,
        stream: true,
        keep_alive: '15m',
        options: {
          num_predict:
            includeThinkFlag && level !== 'low'
              ? maxTokens + getThinkingReserveTokens(level)
              : maxTokens,
          temperature,
        },
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...messagesToSend.map((m, idx) => {
            const isLastUser = m.role === 'user' && idx === messagesToSend.length - 1;
            const msgObj: Record<string, unknown> = { role: m.role, content: m.text };
            if (isLastUser && includeImage && hasImage) {
              msgObj.images = callImages.map((img) => img.base64);
            }
            return msgObj;
          }),
        ],
      };
      if (includeThinkFlag) payload.think = level !== 'low';
      if (kind === 'reading') payload.format = 'json';

      return runRawStream(
        {
          url: `${base}/api/chat`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          timeoutMs: reqTimeoutMs,
        },
        (chunk) => {
          buf += chunk;
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            try {
              const json = JSON.parse(line) as {
                done?: boolean;
                done_reason?: string;
                prompt_eval_count?: number;
                eval_count?: number;
                message?: { content?: string; thinking?: string };
              };
              if (json.message?.content) emit(json.message.content);
              if (json.done && json.done_reason && callbacks.onFinishReason) {
                callbacks.onFinishReason(
                  json.done_reason === 'length' ? 'length' : json.done_reason === 'stop' ? 'stop' : 'other',
                );
              }
              if (json.done && callbacks.onUsage && (json.prompt_eval_count || json.eval_count)) {
                const inp = Number(json.prompt_eval_count) || 0;
                const out = Number(json.eval_count) || 0;
                if (inp + out > 0) {
                  callbacks.onUsage({ inputTokens: inp, outputTokens: out, totalTokens: inp + out });
                }
              }
            } catch {
              // Ignorar
            }
          }
        },
        callbacks.signal,
      );
    };

    let res = await attemptOllama(true, hasImage);
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptOllama(true, false);
      if (res.ok) params.onVisionUnsupported?.();
    }
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      res = await attemptOllama(false, hasImage);
      if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
        res = await attemptOllama(false, false);
        if (res.ok) params.onVisionUnsupported?.();
      }
    }
    if (!res.ok) {
      throw new Error(
        res.error || `Ollama respondió ${res.status}. Verifica que esté abierto en ${base}.`,
      );
    }
    if (!fullText && !callbacks.signal?.aborted) {
      throw new Error('Ollama devolvió una respuesta vacía.');
    }
    return fullText.trim();
  }

  // ---- OpenAI, LM Studio, OpenRouter, Groq, DeepSeek, xAI, Mistral, Custom (SSE) ----
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://sumikoto.local';
    headers['X-Title'] = 'SUMIKOTO';
  }
  const model = config.model.trim() || preset.defaultModel;
  const reasoningEffort = getOpenAiReasoningEffort(config.provider, model, level);

  const attemptOpenAiStream = async (
    includeReasoning: boolean,
    includeImage: boolean,
    includeUsage = true,
  ) => {
    fullText = '';
    let buf = '';
    const bodyObj: Record<string, unknown> = {
      model,
      stream: true,
      max_tokens:
        includeReasoning && reasoningEffort && reasoningEffort !== 'none'
          ? maxTokens + getThinkingReserveTokens(level)
          : maxTokens,
      temperature,
      messages: [
        { role: 'system', content: params.systemPrompt },
        ...messagesToSend.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === messagesToSend.length - 1;
          if (isLastUser && includeImage && hasImage) {
            return {
              role: m.role,
              content: [
                { type: 'text', text: m.text },
                ...callImages.map((img) => ({
                  type: 'image_url',
                  image_url: {
                    url: `data:${img.mimeType};base64,${img.base64}`,
                  },
                })),
              ],
            };
          }
          return { role: m.role, content: m.text };
        }),
      ],
    };
    if (includeUsage) {
      bodyObj.stream_options = { include_usage: true };
    }
    if (includeReasoning && reasoningEffort) {
      bodyObj.reasoning_effort = reasoningEffort;
    }

    return runRawStream(
      {
        url: `${base}/chat/completions`,
        headers,
        body: JSON.stringify(bodyObj),
        timeoutMs: reqTimeoutMs,
      },
      (chunk) => {
        buf += chunk;
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const json = JSON.parse(payload) as {
              choices?: { finish_reason?: string | null; delta?: { content?: string } }[];
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
                total_tokens?: number;
                cost?: number;
              };
            };
            const fin = json.choices?.[0]?.finish_reason;
            if (fin && callbacks.onFinishReason) {
              callbacks.onFinishReason(
                fin === 'length' ? 'length' : fin === 'stop' ? 'stop' : 'other',
              );
            }
            if (json.usage && callbacks.onUsage) {
              const inp = Number(json.usage.prompt_tokens) || 0;
              const out = Number(json.usage.completion_tokens) || 0;
              const tot = Number(json.usage.total_tokens) || inp + out;
              const providerCostUsd =
                typeof json.usage.cost === 'number' && Number.isFinite(json.usage.cost)
                  ? json.usage.cost
                  : undefined;
              if (tot > 0) {
                callbacks.onUsage({
                  inputTokens: inp,
                  outputTokens: out,
                  totalTokens: tot,
                  providerCostUsd,
                });
              }
            }
            // Ignoramos reasoning_content para no ensuciar ni bloquear la salida visible
            const piece = json.choices?.[0]?.delta?.content;
            if (piece) emit(piece);
          } catch {
            // Ignorar fragmento SSE parcial
          }
        }
      },
      callbacks.signal,
    );
  };

  let res = await attemptOpenAiStream(Boolean(reasoningEffort), hasImage, true);
  if (!res.ok && (res.status === 400 || res.status === 422)) {
    res = await attemptOpenAiStream(Boolean(reasoningEffort), hasImage, false);
  }
  if (!res.ok && (res.status === 400 || res.status === 422) && reasoningEffort) {
    res = await attemptOpenAiStream(false, hasImage, false);
  }
  if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
    res = await attemptOpenAiStream(false, false, false);
    if (res.ok) params.onVisionUnsupported?.();
  }
  if (!res.ok) {
    throw new Error(
      res.error ||
        `${preset.name} respondió ${res.status}: ${(res.text || '').slice(0, 180)}`,
    );
  }
  if (!fullText && !callbacks.signal?.aborted) {
    throw new Error(`${preset.name} devolvió una respuesta vacía.`);
  }
  return fullText.trim();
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

const JA_CHAR_RE = /[\u3040-\u30ff\u4e00-\u9faf]/;
const LATIN_WORD_RE = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{5,}/;

function stripThinkingAndFences(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
    .replace(/```[\w-]*\s*/g, '')
    .replace(/```/g, '')
    .trim();
}

export function parseSubtitleContextWords(raw: string): string[] {
  const cleaned = stripThinkingAndFences(raw);
  if (!cleaned) return [];
  const ctxMatch = cleaned.match(/(?:^|\n)\s*CTX\s*[:：]\s*([^\n]+)/i);
  const source = ctxMatch ? ctxMatch[1] : cleaned;
  const parts = source
    .replace(/^(?:palabras|contexto|keywords|ctx)\s*[:：]\s*/i, '')
    .split(/[,、\/・|;\n]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const token = part
      .replace(/^[\s\-*•0-9.()「」『』"'`（）【】]+|[\s\-*•。！？!?.,;:()「」『』"'`（）【】]+$/g, '')
      .trim();
    if (!token || token.length > 16 || !JA_CHAR_RE.test(token) || seen.has(token)) {
      continue;
    }
    seen.add(token);
    out.push(token);
    if (out.length >= 8) break;
  }
  return out;
}

function stripRepeatedPreviousPrefix(candidate: string, recentLines: string[]): string {
  let out = candidate.trim();
  for (const rawPrev of recentLines) {
    const prev = rawPrev.trim();
    if (!prev) continue;
    const prevNoEnd = prev.replace(/[。！？!?…\s]+$/g, '').trim();
    for (const prefix of [prev, prevNoEnd]) {
      if (!prefix || prefix.length < 2) continue;
      if (out.startsWith(prefix) && out.length > prefix.length) {
        const rest = out.slice(prefix.length).replace(/^[\s。！？!?、,／/・\-—]+/, '').trim();
        if (rest && JA_CHAR_RE.test(rest)) {
          out = rest;
        }
      }
    }
  }
  return out;
}

export function parseSubtitleRefinerOutput(
  rawReply: string,
  rawSubtitleJa: string,
  recentLines: string[] = [],
  useEsSubtitles = false,
): { refinedJa: string; contextWords: string[]; changed: boolean; discard?: boolean } {
  const cleaned = stripThinkingAndFences(rawReply);
  const contextWords = parseSubtitleContextWords(cleaned);
  const rawTrimmed = rawSubtitleJa.trim();
  if (!cleaned) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }

  const jaMatch = cleaned.match(/(?:^|\n)\s*JA\s*[:：]\s*([^\n]+)/i);
  let candidate = (jaMatch ? jaMatch[1] : cleaned.split('\n')[0] || '')
    .replace(/^(?:JA|JAPONÉS|JAPONES|SUBTÍTULO|SUBTITULO)\s*[:：]\s*/i, '')
    .replace(/^[「『"']+|[」』"']+$/g, '')
    .trim();

  if (/^(?:SILENCIO|M[UÚ]SICA|MUSICA|RUIDO|NONE|NULL|NADA|無音|音楽|雑音)$/i.test(candidate)) {
    return { refinedJa: '', contextWords, changed: true, discard: true };
  }

  candidate = stripRepeatedPreviousPrefix(candidate, recentLines);

  if (!candidate || !JA_CHAR_RE.test(candidate)) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }
  if (!LATIN_WORD_RE.test(rawTrimmed) && LATIN_WORD_RE.test(candidate)) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }

  const rawLen = rawTrimmed.length;
  const candLen = candidate.length;
  const minLen = Math.max(1, Math.floor(rawLen * (useEsSubtitles ? 0.3 : 0.4)));
  const maxLen = Math.max(
    rawLen + (useEsSubtitles ? 18 : 14),
    Math.ceil(rawLen * (useEsSubtitles ? 2.6 : 2.1)),
  );
  if (candLen < minLen || candLen > maxLen) {
    return { refinedJa: rawTrimmed, contextWords, changed: false };
  }

  return {
    refinedJa: candidate,
    contextWords,
    changed: candidate !== rawTrimmed,
  };
}

/**
 * Refina una línea recién transcrita por Whisper usando el fotograma actual de la pantalla
 * y las 1–2 líneas previas del diálogo. Diseñada para ejecutarse en segundo plano
 * sin bloquear la visualización del subtítulo y cancelable si habla el usuario.
 */
export async function refineJapaneseSubtitleWithVision(
  config: AiConfig,
  params: {
    rawSubtitleJa: string;
    recentLines?: string[];
    contextWords?: string[];
    imageBase64?: string;
    imageMimeType?: string;
    signal?: AbortSignal;
    useEsSubtitles?: boolean;
    onVisionUnsupported?: () => void;
  },
): Promise<{ refinedJa: string; contextWords: string[]; changed: boolean; discard?: boolean } | null> {
  const rawJa = params.rawSubtitleJa.trim();
  if (!rawJa || params.signal?.aborted || !isAiConfigReady(config)) return null;

  const recentLines = (params.recentLines ?? []).map((s) => s.trim()).filter(Boolean).slice(-2);
  const ctxWords = (params.contextWords ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 14);
  const useEsSubtitles = Boolean(params.useEsSubtitles);

  const systemPrompt = [
    'Eres un corrector rápido de subtítulos japoneses de anime/video (ASR) que mira la pantalla junto al usuario.',
    ...(useEsSubtitles
      ? [
          'Si en la parte inferior del video en pantalla ya hay subtítulos en español hechos para ese video, léelos y úsalos como referencia exacta del significado para corregir los errores fonéticos/kanji de WHISPER al japonés real hablado que coincida tanto con el significado en español como con la fonética de WHISPER.',
          'Ignora cualquier subtítulo japonés flotante superpuesto encima; si no hay subtítulos en español visibles, corrige usando la escena y el contexto normal.',
        ]
      : [
          'Corrige ÚNICAMENTE la línea de WHISPER (errores fonéticos, kanji equivocado, homófonos, nombres propios o cortes de palabras) usando la imagen de pantalla y el contexto.',
        ]),
    'EMITE SOLO palabras reales en japonés habladas en el diálogo O expresiones anime naturales en kana (risa: あはは！/ははは！/ふふふ; asombro o grito: ああああ！/えええ！？/おおお！/うわああ！/はっ！; suspiro: はぁ…).',
    'Si WHISPER parece basura fonética por música de fondo, letra cantada, efectos de sonido o palabras inexistentes/sin sentido, responde EXACTAMENTE: JA: SILENCIO',
    'REGLA CRÍTICA: NUNCA repitas ni copies nada de CONTEXTO_PREVIO dentro de JA:.',
    'JA: debe contener SOLO la versión corregida de WHISPER en japonés natural o JA: SILENCIO.',
    'Responde EXACTAMENTE en 2 líneas, sin explicaciones ni markdown:',
    'JA: <solo la línea de WHISPER corregida en japonés, o SILENCIO>',
    'CTX: <3 a 6 palabras o nombres en japonés (kanji/katakana) de la escena/tema separados por comas; ej: CTX: 時間, 繰り返し, アニメ>',
  ].join('\n');

  const userParts: string[] = [];
  if (ctxWords.length > 0) userParts.push(`GLOSARIO: ${ctxWords.join(', ')}`);
  if (recentLines.length > 0) userParts.push(`CONTEXTO_PREVIO: ${recentLines.join(' / ')}`);
  userParts.push(`WHISPER: ${rawJa}`);

  try {
    const rawReply = await callAiTutorModelStream(
      config,
      {
        systemPrompt,
        messages: [{ role: 'user', text: userParts.join('\n') }],
        images: params.imageBase64
          ? [{ base64: params.imageBase64, mimeType: params.imageMimeType || 'image/jpeg' }]
          : undefined,
        onVisionUnsupported: params.onVisionUnsupported,
        interactionKind: 'chat',
        thinkingLevelOverride: 'low',
        maxTokensOverride: 120,
        temperatureOverride: 0.12,
        timeoutMsOverride: 11000,
      },
      {
        signal: params.signal,
        onToken: () => {},
      },
    );
    if (params.signal?.aborted) return null;
    return parseSubtitleRefinerOutput(rawReply, rawJa, recentLines, useEsSubtitles);
  } catch {
    return null;
  }
}

/**
 * Extrae 4–8 palabras clave japonesas visibles o relevantes en el video compartido
 * (título, nombres de personajes, texto en pantalla, tema) para pre-alimentar a Whisper.
 */
export async function extractScreenContextKeywords(
  config: AiConfig,
  params: {
    imageBase64: string;
    imageMimeType?: string;
    signal?: AbortSignal;
    onVisionUnsupported?: () => void;
  },
): Promise<string[]> {
  if (!params.imageBase64 || params.signal?.aborted || !isAiConfigReady(config)) return [];

  const systemPrompt = [
    'Observa esta captura de pantalla de un video.',
    'Devuelve únicamente 4 a 8 palabras o nombres en japonés (kanji o katakana, nunca en inglés ni español; si hay títulos en otro idioma tradúcelos al japonés) relevantes para el tema, título, personajes, lugar o acción visible.',
    'Responde en 1 sola línea exacta, sin explicaciones:',
    'CTX: 時間ループ, 繰り返し, アニメ, 学園',
  ].join('\n');

  try {
    const rawReply = await callAiTutorModelStream(
      config,
      {
        systemPrompt,
        messages: [{ role: 'user', text: 'Extrae las palabras clave japonesas de esta pantalla.' }],
        images: [{ base64: params.imageBase64, mimeType: params.imageMimeType || 'image/jpeg' }],
        onVisionUnsupported: params.onVisionUnsupported,
        interactionKind: 'chat',
        thinkingLevelOverride: 'low',
        maxTokensOverride: 65,
        temperatureOverride: 0.15,
        timeoutMsOverride: 10000,
      },
      {
        signal: params.signal,
        onToken: () => {},
      },
    );
    if (params.signal?.aborted) return [];
    return parseSubtitleContextWords(rawReply);
  } catch {
    return [];
  }
}

const DYNAMIC_GLOSS_STORAGE_KEY = 'sumikoto_dynamic_gloss_v1';
const DYNAMIC_GLOSS_MAX_ENTRIES = 1500;
const inFlightGlossLookups = new Map<string, Promise<{ reading?: string; meaningEs: string } | null>>();

export function loadCachedDynamicGlosses(): Record<string, { reading?: string; meaningEs: string }> {
  try {
    const raw = window.localStorage.getItem(DYNAMIC_GLOSS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, { reading?: string; meaningEs: string }> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k || !v || typeof v !== 'object') continue;
      const item = v as { reading?: unknown; meaningEs?: unknown };
      if (typeof item.meaningEs !== 'string' || !item.meaningEs.trim()) continue;
      out[k] =
        typeof item.reading === 'string' && item.reading.trim()
          ? { reading: item.reading.trim(), meaningEs: item.meaningEs.trim() }
          : { meaningEs: item.meaningEs.trim() };
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedDynamicGlosses(
  map: Record<string, { reading?: string; meaningEs: string }>,
): void {
  try {
    const entries = Object.entries(map);
    const trimmed =
      entries.length > DYNAMIC_GLOSS_MAX_ENTRIES
        ? Object.fromEntries(entries.slice(entries.length - DYNAMIC_GLOSS_MAX_ENTRIES))
        : map;
    window.localStorage.setItem(DYNAMIC_GLOSS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignorar si localStorage está lleno o bloqueado
  }
}

export async function lookupJapaneseWordsBatch(
  words: string[],
): Promise<Record<string, { reading?: string; meaningEs: string }>> {
  const cleanList = Array.from(
    new Set(words.map((w) => w.trim()).filter((w) => w && w.length <= 32)),
  ).slice(0, 16);
  if (cleanList.length === 0) return {};

  const out: Record<string, { reading?: string; meaningEs: string }> = {};
  const toFetch: string[] = [];
  const waiting: Promise<void>[] = [];

  for (const w of cleanList) {
    const inflight = inFlightGlossLookups.get(w);
    if (inflight) {
      waiting.push(
        inflight.then((res) => {
          if (res) out[w] = res;
        }),
      );
    } else {
      toFetch.push(w);
    }
  }

  if (toFetch.length > 0) {
    const batchPromise = (async () => {
      try {
        if (window.sumikotoAPI?.lookupJaWordsBatch) {
          const res = await window.sumikotoAPI.lookupJaWordsBatch(toFetch);
          return res?.ok && res.entries ? res.entries : {};
        }
        if (typeof fetch !== 'undefined') {
          const resp = await fetch('/api/dict-ja', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ words: toFetch }),
            signal: AbortSignal.timeout(7000),
          });
          if (!resp.ok) return {};
          const json = (await resp.json()) as {
            ok?: boolean;
            entries?: Record<string, { reading?: string; meaningEs: string }>;
          };
          return json?.entries ?? {};
        }
      } catch {
        return {};
      }
      return {};
    })();

    for (const w of toFetch) {
      const wordPromise = batchPromise
        .then((entries) => entries[w] ?? null)
        .finally(() => {
          if (inFlightGlossLookups.get(w) === wordPromise) {
            inFlightGlossLookups.delete(w);
          }
        });
      inFlightGlossLookups.set(w, wordPromise);
      waiting.push(
        wordPromise.then((res) => {
          if (res) out[w] = res;
        }),
      );
    }
  }

  await Promise.all(waiting);
  return out;
}

/** Fallback offline: si no hay internet, consulta brevemente a la IA activa (si es local/está lista). */
export async function lookupSingleJapaneseWordWithAi(
  config: AiConfig,
  word: string,
): Promise<{ reading?: string; meaningEs: string } | null> {
  const cleanWord = word.trim();
  if (!cleanWord || !isAiConfigReady(config)) return null;
  const hasKanji = /[\u4e00-\u9faf々]/.test(cleanWord);
  try {
    const reply = await callAiTutorModelStream(
      config,
      {
        systemPrompt: [
          'Responde ÚNICAMENTE en 2 líneas exactas, sin explicaciones:',
          'FURI: <lectura en hiragana>',
          'ES: <traducción breve en español (1 a 4 palabras)>',
        ].join('\n'),
        messages: [{ role: 'user', text: cleanWord }],
        interactionKind: 'chat',
        thinkingLevelOverride: 'low',
        maxTokensOverride: 36,
        temperatureOverride: 0.1,
        timeoutMsOverride: 7000,
      },
      { onToken: () => {} },
    );
    const cleaned = stripThinkingAndFences(reply);
    const furiMatch = cleaned.match(/(?:^|\n)\s*FURI\s*[:：]\s*([^\n]+)/i);
    const esMatch = cleaned.match(/(?:^|\n)\s*ES\s*[:：]\s*([^\n]+)/i);
    const meaningEs = (esMatch?.[1] || '').trim().slice(0, 80);
    if (!meaningEs || meaningEs === cleanWord) return null;
    const rawFuri = (furiMatch?.[1] || '').trim().replace(/\s+/g, '');
    const reading =
      hasKanji && rawFuri && /^[\u3040-\u30ffー]+$/.test(rawFuri) ? rawFuri : undefined;
    return reading ? { reading, meaningEs } : { meaningEs };
  } catch {
    return null;
  }
}

export function estimateJapaneseMixTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x3000 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.max(1, Math.round(cjk * 0.78 + other * 0.26));
}

export function formatTokenCount(n: number): string {
  const val = Math.max(0, Math.round(n));
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(val >= 10_000_000 ? 1 : 2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(val >= 100_000 ? 1 : 1)}k`;
  return String(val);
}

export function formatDurationSec(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}m ${s}s`;
  }
  return `${sec.toFixed(1)} s`;
}

export function formatUsdCost(costUsd: number): string {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return '$0.00';
  if (costUsd < 0.0001) return '<$0.0001';
  if (costUsd < 0.01) return `$${costUsd.toFixed(4)}`;
  if (costUsd < 1) return `$${costUsd.toFixed(3)}`;
  return `$${costUsd.toFixed(2)}`;
}

export function getCatalogModelQuota(
  provider: AiProviderId,
  modelId: string,
): AiModelQuotaInfo {
  const m = (modelId || '').toLowerCase();

  if (provider === 'lmstudio' || provider === 'ollama') {
    const ctx =
      m.includes('qwen4') || m.includes('gemini')
        ? 1048576
        : m.includes('qwen3.5') || m.includes('gemma-4-12b') || m.includes('gemma-4-e4b')
          ? 262144
          : m.includes('gemma-4') || m.includes('llama-3') || m.includes('qwen2.5')
            ? 131072
            : 32768;
    return {
      contextWindow: ctx,
      inputPricePer1M: 0,
      outputPricePer1M: 0,
      isLocal: true,
      source: 'catalog',
    };
  }

  if (provider === 'openrouter' && m.includes(':free')) {
    return {
      contextWindow: 128000,
      inputPricePer1M: 0,
      outputPricePer1M: 0,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'gemini') {
    if (m.includes('2.5-pro') || m.includes('pro')) {
      return { contextWindow: 1048576, inputPricePer1M: 1.25, outputPricePer1M: 10, isLocal: false, source: 'catalog' };
    }
    if (m.includes('flash-lite')) {
      return { contextWindow: 1048576, inputPricePer1M: 0.1, outputPricePer1M: 0.4, isLocal: false, source: 'catalog' };
    }
    if (m.includes('2.0-flash')) {
      return { contextWindow: 1048576, inputPricePer1M: 0.1, outputPricePer1M: 0.4, isLocal: false, source: 'catalog' };
    }
    return { contextWindow: 1048576, inputPricePer1M: 0.3, outputPricePer1M: 2.5, isLocal: false, source: 'catalog' };
  }

  if (provider === 'openai') {
    if (m.includes('gpt-5-nano')) return { contextWindow: 400000, inputPricePer1M: 0.05, outputPricePer1M: 0.4, isLocal: false, source: 'catalog' };
    if (m.includes('gpt-5-mini')) return { contextWindow: 400000, inputPricePer1M: 0.25, outputPricePer1M: 2, isLocal: false, source: 'catalog' };
    if (m.includes('gpt-5')) return { contextWindow: 400000, inputPricePer1M: 1.25, outputPricePer1M: 10, isLocal: false, source: 'catalog' };
    if (m.includes('gpt-4.1-nano')) return { contextWindow: 1048576, inputPricePer1M: 0.1, outputPricePer1M: 0.4, isLocal: false, source: 'catalog' };
    if (m.includes('gpt-4.1-mini')) return { contextWindow: 1048576, inputPricePer1M: 0.4, outputPricePer1M: 1.6, isLocal: false, source: 'catalog' };
    if (m.includes('gpt-4.1')) return { contextWindow: 1048576, inputPricePer1M: 2, outputPricePer1M: 8, isLocal: false, source: 'catalog' };
    if (m.includes('gpt-4o-mini')) return { contextWindow: 128000, inputPricePer1M: 0.15, outputPricePer1M: 0.6, isLocal: false, source: 'catalog' };
    return { contextWindow: 128000, inputPricePer1M: 2.5, outputPricePer1M: 10, isLocal: false, source: 'catalog' };
  }

  if (provider === 'anthropic') {
    if (m.includes('haiku')) return { contextWindow: 200000, inputPricePer1M: 0.8, outputPricePer1M: 4, isLocal: false, source: 'catalog' };
    if (m.includes('opus')) return { contextWindow: 200000, inputPricePer1M: 15, outputPricePer1M: 75, isLocal: false, source: 'catalog' };
    return { contextWindow: 200000, inputPricePer1M: 3, outputPricePer1M: 15, isLocal: false, source: 'catalog' };
  }

  if (provider === 'groq') {
    if (m.includes('70b')) return { contextWindow: 131072, inputPricePer1M: 0.59, outputPricePer1M: 0.79, isLocal: false, source: 'catalog' };
    return { contextWindow: 131072, inputPricePer1M: 0.05, outputPricePer1M: 0.08, isLocal: false, source: 'catalog' };
  }

  if (provider === 'deepseek') {
    if (m.includes('reasoner') || m.includes('r1')) {
      return { contextWindow: 128000, inputPricePer1M: 0.55, outputPricePer1M: 2.19, isLocal: false, source: 'catalog' };
    }
    return { contextWindow: 128000, inputPricePer1M: 0.27, outputPricePer1M: 1.1, isLocal: false, source: 'catalog' };
  }

  if (provider === 'xai') {
    if (m.includes('mini')) return { contextWindow: 131072, inputPricePer1M: 0.3, outputPricePer1M: 0.5, isLocal: false, source: 'catalog' };
    return { contextWindow: 131072, inputPricePer1M: 3, outputPricePer1M: 15, isLocal: false, source: 'catalog' };
  }

  if (provider === 'mistral') {
    if (m.includes('large')) return { contextWindow: 128000, inputPricePer1M: 2, outputPricePer1M: 6, isLocal: false, source: 'catalog' };
    return { contextWindow: 128000, inputPricePer1M: 0.1, outputPricePer1M: 0.3, isLocal: false, source: 'catalog' };
  }

  if (provider === 'custom') {
    return { contextWindow: 32768, inputPricePer1M: 0, outputPricePer1M: 0, isLocal: true, source: 'catalog' };
  }

  return { contextWindow: 128000, inputPricePer1M: 0.5, outputPricePer1M: 1.5, isLocal: false, source: 'catalog' };
}

export function computeAiTurnCostUsd(
  quota: AiModelQuotaInfo,
  inputTokens: number,
  outputTokens: number,
  providerReportedCostUsd?: number,
): number {
  if (typeof providerReportedCostUsd === 'number' && Number.isFinite(providerReportedCostUsd)) {
    return Math.max(0, providerReportedCostUsd);
  }
  if (quota.isLocal) return 0;
  const inp = Math.max(0, inputTokens) * (quota.inputPricePer1M / 1_000_000);
  const out = Math.max(0, outputTokens) * (quota.outputPricePer1M / 1_000_000);
  return Math.max(0, inp + out);
}

/**
 * Consulta en vivo la ventana de contexto real (y saldo en OpenRouter) sin bloquear ni lanzar errores.
 */
export async function fetchLiveModelQuota(config: AiConfig): Promise<AiModelQuotaInfo> {
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const model = config.model.trim() || preset.defaultModel;
  const fallback = getCatalogModelQuota(config.provider, model);
  if (!model) return fallback;

  try {
    if (config.provider === 'lmstudio') {
      const origin = base.replace(/\/v1$/i, '');
      const res = await aiRequest({
        url: `${origin}/api/v0/models`,
        method: 'GET',
        timeoutMs: 3000,
      });
      if (!res.ok || !res.text) return fallback;
      const json = JSON.parse(res.text) as {
        data?: { id?: string; loaded_context_length?: number; max_context_length?: number }[];
      };
      const entry = (json.data ?? []).find((d) => d.id === model);
      const ctx = Number(entry?.loaded_context_length || entry?.max_context_length) || 0;
      if (ctx > 0) {
        return { ...fallback, contextWindow: ctx, source: 'live' };
      }
      return fallback;
    }

    if (config.provider === 'ollama') {
      const res = await aiRequest({
        url: `${base}/api/show`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: model }),
        timeoutMs: 3000,
      });
      if (!res.ok || !res.text) return fallback;
      const json = JSON.parse(res.text) as { model_info?: Record<string, unknown> };
      const info = json.model_info ?? {};
      for (const [k, v] of Object.entries(info)) {
        if (k.endsWith('.context_length') && typeof v === 'number' && v > 0) {
          return { ...fallback, contextWindow: v, source: 'live' };
        }
      }
      return fallback;
    }

    if (config.provider === 'gemini') {
      const key = config.apiKey.trim();
      if (!key) return fallback;
      const res = await aiRequest({
        url: `${base}/models/${encodeURIComponent(model)}?key=${encodeURIComponent(key)}`,
        method: 'GET',
        timeoutMs: 3000,
      });
      if (!res.ok || !res.text) return fallback;
      const json = JSON.parse(res.text) as { inputTokenLimit?: number };
      const ctx = Number(json.inputTokenLimit) || 0;
      if (ctx > 0) {
        return { ...fallback, contextWindow: ctx, source: 'live' };
      }
      return fallback;
    }

    if (config.provider === 'openrouter') {
      const headers: Record<string, string> = {};
      if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      const [modelsRes, keyRes] = await Promise.all([
        aiRequest({ url: `${base}/models`, method: 'GET', headers, timeoutMs: 3000 }),
        config.apiKey.trim()
          ? aiRequest({ url: `${base}/auth/key`, method: 'GET', headers, timeoutMs: 3000 })
          : Promise.resolve(null),
      ]);
      let next = { ...fallback };
      if (modelsRes.ok && modelsRes.text) {
        const mj = JSON.parse(modelsRes.text) as {
          data?: {
            id?: string;
            context_length?: number;
            pricing?: { prompt?: string | number; completion?: string | number };
          }[];
        };
        const found = (mj.data ?? []).find((d) => d.id === model);
        if (found) {
          const ctx = Number(found.context_length) || next.contextWindow;
          const pIn = Number(found.pricing?.prompt);
          const pOut = Number(found.pricing?.completion);
          next = {
            ...next,
            contextWindow: ctx,
            inputPricePer1M: Number.isFinite(pIn) && pIn >= 0 ? pIn * 1_000_000 : next.inputPricePer1M,
            outputPricePer1M: Number.isFinite(pOut) && pOut >= 0 ? pOut * 1_000_000 : next.outputPricePer1M,
            source: 'live',
          };
        }
      }
      if (keyRes && keyRes.ok && keyRes.text) {
        const kj = JSON.parse(keyRes.text) as {
          data?: { limit?: number | null; limit_remaining?: number | null };
        };
        if (kj.data) {
          next.accountLimitUsd =
            typeof kj.data.limit === 'number' ? kj.data.limit : null;
          next.accountRemainingUsd =
            typeof kj.data.limit_remaining === 'number' ? kj.data.limit_remaining : null;
        }
      }
      return next;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

// ============================================================
// Búsqueda en internet para la IA (todos los proveedores)
// ============================================================
const WEB_TRIVIAL_RE =
  /^(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|hey|hi|hello|gracias|muchas gracias|ok|okey|okay|s[ií]|no|bien|muy bien|vale|dale|claro|perfecto|genial|listo|entiendo|entendido|jaja+|haha+|adi[oó]s|chau|chao|bye|こんにちは|こんばんは|おはよう(ございます)?|ありがとう(ございます)?|はい|いいえ|わかりました|わかりません|さようなら|またね)[!?.。！？\s]*$/i;

const WEB_DECK_PROMPT_RE =
  /(ens[eé]ñame.*palabras\s+nuevas\s+de\s+mi\s+mazo|repasemos\s+mis\s+palabras\s+dif[ií]ciles|dime\s+una\s+palabra\s+de\s+mi\s+mazo)/i;

const WEB_SEARCH_LEADIN_RE =
  /^(?:por\s+favor[,\s]+)?(?:puedes|pod[eé]s|me\s+puedes|me\s+pod[eé]s|quiero\s+que\s+)?(?:buscar|busca|b[uú]scame|investigar|investiga|averiguar|averigua|consultar|consulta)\s+(?:en\s+(?:internet|la\s+web|google|el\s+navegador)\s+)?(?:sobre\s+|acerca\s+de\s+|qu[eé]\s+pas[oó]\s+con\s+|informaci[oó]n\s+de\s+)?/i;

const WEB_EXPLICIT_INTENT_RE =
  /\b(busca|b[uú]scame|buscar|internet|en\s+la\s+web|online|google|investiga|actualidad|noticias?|hoy|ahora|reciente|[úu]ltim[oa]s?|parche|patch|precio|d[oó]lar|clima|tiempo|cu[aá]ndo|qu[ií][eé]n\s+es|qu[eé]\s+es|d[oó]nde\s+est[aá]|estreno|resultado|2025|2026|2027)\b|[?？]|最新|今日|ニュース|天気|調べ/i;

export function shouldRunWebSearchForTurn(userText: string): {
  shouldSearch: boolean;
  query: string;
} {
  const raw = userText.replace(/\s+/g, ' ').trim();
  if (!raw || WEB_TRIVIAL_RE.test(raw) || WEB_DECK_PROMPT_RE.test(raw)) {
    return { shouldSearch: false, query: '' };
  }
  const stripped = raw
    .replace(WEB_SEARCH_LEADIN_RE, '')
    .replace(/^[¿¡]+/, '')
    .replace(/[?!.。！？]+$/, '')
    .trim();
  const query = (stripped.length >= 2 ? stripped : raw).slice(0, 140);
  if (!query) return { shouldSearch: false, query: '' };

  if (WEB_EXPLICIT_INTENT_RE.test(raw)) {
    return { shouldSearch: true, query };
  }
  const words = query.split(/\s+/).filter((w) => w.length >= 2);
  const jaChars = (query.match(/[\u3040-\u30ff\u4e00-\u9faf]/g) || []).length;
  if (words.length >= 2 || jaChars >= 5) {
    return { shouldSearch: true, query };
  }
  return { shouldSearch: false, query: '' };
}

export async function searchWebForAi(
  query: string,
  opts?: { maxResults?: number },
): Promise<AiWebSource[]> {
  const clean = query.replace(/\s+/g, ' ').trim().slice(0, 160);
  if (!clean) return [];
  const maxResults = Math.max(1, Math.min(12, Math.round(opts?.maxResults ?? 5)));
  try {
    if (window.sumikotoAPI?.searchWeb) {
      const res = await window.sumikotoAPI.searchWeb(clean, { maxResults });
      return res?.ok && Array.isArray(res.results) ? res.results.slice(0, maxResults) : [];
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/web-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: clean, maxResults }),
        signal: AbortSignal.timeout(12000),
      });
      if (!resp.ok) return [];
      const json = (await resp.json()) as { ok?: boolean; results?: AiWebSource[] };
      return json?.ok && Array.isArray(json.results) ? json.results.slice(0, maxResults) : [];
    }
  } catch {
    return [];
  }
  return [];
}

export async function readWebPagesForAi(
  urls: string[],
  query?: string,
): Promise<{ url: string; title: string; domain: string; text: string }[]> {
  const cleanUrls = urls
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 10);
  if (cleanUrls.length === 0) return [];
  try {
    if (window.sumikotoAPI?.readWebPages) {
      const res = await window.sumikotoAPI.readWebPages(cleanUrls, query);
      return res?.ok && Array.isArray(res.pages) ? res.pages : [];
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/web-read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: cleanUrls, query }),
        signal: AbortSignal.timeout(18000),
      });
      if (!resp.ok) return [];
      const json = (await resp.json()) as {
        ok?: boolean;
        pages?: { url: string; title: string; domain: string; text: string }[];
      };
      return json?.ok && Array.isArray(json.pages) ? json.pages : [];
    }
  } catch {
    return [];
  }
  return [];
}

export function formatWebSearchContextBlock(query: string, results: AiWebSource[]): string {
  if (!results.length) return '';
  const today = new Date().toISOString().slice(0, 10);
  const lines = results.slice(0, 12).map((r, i) => {
    const meta = [r.domain, r.publishedAt].filter(Boolean).join(', ');
    const snip = r.snippet ? `: ${r.snippet.slice(0, 600)}` : '';
    return `[${i + 1}] ${r.title}${meta ? ` (${meta})` : ''}${snip}`;
  });
  return `[INFORMACIÓN DE INTERNET (fecha actual: ${today}) para «${query}»:\n${lines.join('\n')}\nINSTRUCCIÓN: Usa activamente estos datos reales de internet para aportar información extra, precisa y útil sobre el tema, sin limitarte a 1–2 frases cortas ni inventar hechos ausentes.]`;
}
