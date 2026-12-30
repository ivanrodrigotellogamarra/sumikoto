import type {
  AiConfig,
  AiLanguageMode,
  AiSttQuality,
  SttStreamChunkResult,
  SttTranscribeResult,
} from '../../types/app';
import { AI_PROVIDER_PRESETS } from './presets';
import { aiRequest } from './transport';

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

export async function transcribeWithWhisper(
  config: AiConfig,
  audioBase64: string,
  mimeType: string,
): Promise<SttTranscribeResult | null> {
  if (config.provider !== 'openai' && config.provider !== 'groq') return null;
  if (!config.apiKey.trim()) return null;
  const preset = AI_PROVIDER_PRESETS[config.provider];
  const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
  const whisperModel = config.provider === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1';
  const { bodyBase64, contentType } = buildMultipartAudioBody(audioBase64, mimeType, whisperModel);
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
      if (res?.error === 'stt_timeout') {
        return { ok: true, state: 'idle', word_detected: false, reason: 'stt_timeout' };
      }
      return { ok: true, state: 'idle', word_detected: false };
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/stt-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pcm16Base64, hintLang, finalize, channel }),
        signal: AbortSignal.timeout(channel === 'sys_ref' ? 2500 : 25000),
      });
      if (resp.status === 404 || resp.status === 405) return null;
      if (!resp.ok) return { ok: true, state: 'idle', word_detected: false };
      const json = (await resp.json()) as SttStreamChunkResult;
      if (json && json.ok) return json;
      if (json?.error === 'stt_unavailable') return null;
      return { ok: true, state: 'idle', word_detected: false };
    }
  } catch {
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

export interface SttSetConfigResult {
  ok: boolean;
  quality?: AiSttQuality;
  resolvedQuality?: AiSttQuality;
  resolved_quality?: AiSttQuality;
  model?: string;
  engine?: string;
  autoSummary?: string;
  auto_summary?: string;
  fallbackNote?: string;
  fallback_note?: string;
  customModelPath?: string;
  custom_model_path?: string;
  customModelTier?: 'fast' | 'medium' | 'high';
  custom_model_tier?: 'fast' | 'medium' | 'high';
  customModelSizeMb?: number;
  custom_model_size_mb?: number;
  error?: string;
}

function normalizeSttConfigResult(raw: SttSetConfigResult | null): SttSetConfigResult | null {
  if (!raw) return null;
  const resolvedQuality = raw.resolvedQuality ?? raw.resolved_quality;
  const autoSummary = raw.autoSummary ?? raw.auto_summary;
  const fallbackNote = raw.fallbackNote ?? raw.fallback_note;
  const customModelPath = raw.customModelPath ?? raw.custom_model_path;
  const customModelTier = raw.customModelTier ?? raw.custom_model_tier;
  const customModelSizeMb = raw.customModelSizeMb ?? raw.custom_model_size_mb;
  return {
    ...raw,
    ...(resolvedQuality ? { resolvedQuality } : {}),
    ...(autoSummary ? { autoSummary } : {}),
    ...(fallbackNote ? { fallbackNote } : {}),
    ...(customModelPath !== undefined ? { customModelPath } : {}),
    ...(customModelTier ? { customModelTier } : {}),
    ...(typeof customModelSizeMb === 'number' ? { customModelSizeMb } : {}),
  };
}

export async function configureLocalStt(payload: {
  quality?: AiSttQuality;
  deckWordsJa?: string[];
  hintLang?: AiLanguageMode;
  customModelPath?: string;
}): Promise<SttSetConfigResult | null> {
  try {
    if (window.sumikotoAPI?.sttSetConfig) {
      const res = await window.sumikotoAPI.sttSetConfig(payload);
      return normalizeSttConfigResult(res);
    }
    if (typeof fetch !== 'undefined') {
      const resp = await fetch('/api/stt-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(600000),
      });
      if (!resp.ok) return null;
      return normalizeSttConfigResult((await resp.json()) as SttSetConfigResult);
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

async function transcribeWithCustomHttpAsr(
  config: AiConfig,
  audioBase64: string,
  mimeType: string,
): Promise<SttTranscribeResult | null> {
  const rawUrl = (config.customSttModelPath || '').trim();
  if (!/^https?:\/\//i.test(rawUrl)) return null;
  const cleanBase = rawUrl.replace(/\/+$/, '');
  const endpoint = /\/transcriptions$/i.test(cleanBase)
    ? cleanBase
    : /\/audio$/i.test(cleanBase)
      ? `${cleanBase}/transcriptions`
      : `${cleanBase}/audio/transcriptions`;
  const modelName = (config.customSttModelLabel || '').trim() || 'default';
  const { bodyBase64, contentType } = buildMultipartAudioBody(audioBase64, mimeType, modelName);
  const res = await aiRequest({
    url: endpoint,
    method: 'POST',
    headers: { 'Content-Type': contentType },
    bodyBase64,
    timeoutMs: 25000,
  });
  if (!res.ok || !res.text) return null;
  try {
    const json = JSON.parse(res.text) as { text?: string; language?: string };
    const text = (typeof json.text === 'string' ? json.text : '').trim();
    if (!text) return { ok: true, text: '', ignored: true, reason: 'no_words', engine: 'http-asr' };
    const hasKana = /[\u3040-\u30ff]/.test(text);
    const langLow = String(json.language || '').toLowerCase();
    return {
      ok: true,
      text,
      language: hasKana || langLow.startsWith('ja') ? 'ja' : 'es',
      ignored: false,
      engine: 'http-asr',
    };
  } catch {
    return null;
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

  // 0) Endpoint HTTP personalizado de transcripción de voz (si el usuario configuró una URL)
  if (config.customSttModelPath && /^https?:\/\//i.test(config.customSttModelPath.trim())) {
    try {
      const httpRes = await transcribeWithCustomHttpAsr(config, audioBase64, mimeType);
      if (httpRes && httpRes.ok) return httpRes;
    } catch {
      // Fallback al STT local integrado
    }
  }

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
