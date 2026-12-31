import type { AiConfig, AiThinkingLevel } from '../../../types/app';
import { AI_PROVIDER_PRESETS, sanitizeApiKeyInput } from '../presets';
import { getGeminiThinkingConfig } from '../thinking';
import { aiRequest, runRawStream } from '../transport';
import {
  friendlyConnectionError,
  resolveTutorContext,
  type AiConnectionTestResult,
  type AiProviderAdapter,
  type CallTutorParams,
  type StreamTutorCallbacks,
  type StreamTutorParams,
} from './types';

type GeminiThinkingStyle = 'primary' | 'budget' | 'low_level' | 'minimal_level' | 'none';

const geminiThinkingStyleCache = new Map<string, GeminiThinkingStyle>();

export function resetGeminiThinkingCache(): void {
  geminiThinkingStyleCache.clear();
}

function budgetForGeminiLevel(level: AiThinkingLevel, isPro: boolean): number {
  if (level === 'low') return isPro ? 128 : 0;
  if (level === 'medium') return 1024;
  if (level === 'ultra') return 16384;
  return 4096;
}

function buildGeminiThinkingCandidates(
  model: string,
  level: AiThinkingLevel,
): { style: GeminiThinkingStyle; cfg: Record<string, unknown> | null }[] {
  const lowModel = model.toLowerCase();
  const isGemma4 = lowModel.includes('gemma-4');
  const isPro = lowModel.includes('pro');
  const primary = getGeminiThinkingConfig(model, level);
  const candidates: { style: GeminiThinkingStyle; cfg: Record<string, unknown> | null }[] = [];

  if (!primary) {
    return [{ style: 'none', cfg: null }];
  }

  candidates.push({ style: 'primary', cfg: primary });
  if ('thinkingLevel' in primary) {
    if (!isGemma4) {
      candidates.push({
        style: 'budget',
        cfg: { thinkingBudget: budgetForGeminiLevel(level, isPro) },
      });
      if (primary.thinkingLevel === 'minimal') {
        candidates.push({ style: 'low_level', cfg: { thinkingLevel: 'low' } });
      }
    }
  } else if ('thinkingBudget' in primary) {
    candidates.push({
      style: 'minimal_level',
      cfg: { thinkingLevel: isPro ? 'low' : 'minimal' },
    });
  }
  candidates.push({ style: 'none', cfg: null });

  const cachedStyle = geminiThinkingStyleCache.get(lowModel);
  if (cachedStyle) {
    const idx = candidates.findIndex((c) => c.style === cachedStyle);
    if (idx > 0) {
      const [hit] = candidates.splice(idx, 1);
      candidates.unshift(hit);
    }
  }
  return candidates;
}

function buildGeminiContents(
  params: CallTutorParams,
  callImages: { base64: string; mimeType: string }[],
  includeImage: boolean,
) {
  const hasImage = callImages.length > 0;
  return params.messages.map((m, idx) => {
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
}

// Google Gemini (soporta audio multimodal e imágenes de pantalla/cámara en inlineData!)
export const geminiAdapter: AiProviderAdapter = {
  protocol: 'gemini',

  async callTutor(config: AiConfig, params: CallTutorParams): Promise<string> {
    const { base, key, model, level, maxTokens, reqTimeoutMs, callImages, hasImage } =
      resolveTutorContext(config, params, 'reading');

    const thinkCandidates = buildGeminiThinkingCandidates(model, level);
    const lowModel = model.toLowerCase();

    const attemptGemini = (
      thinkOverride: Record<string, unknown> | null,
      includeImage: boolean,
    ) => {
      const reserve =
        thinkOverride && typeof thinkOverride.thinkingBudget === 'number'
          ? thinkOverride.thinkingBudget
          : 0;
      const generationConfig: Record<string, unknown> = {
        temperature: 0.55,
        maxOutputTokens: thinkOverride ? maxTokens + reserve : maxTokens,
        responseMimeType: 'application/json',
      };
      if (thinkOverride) {
        generationConfig.thinkingConfig = thinkOverride;
      }
      return aiRequest({
        url: `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: buildGeminiContents(params, callImages, includeImage),
          generationConfig,
        }),
        timeoutMs: reqTimeoutMs,
      });
    };

    let res = await attemptGemini(thinkCandidates[0].cfg, hasImage);
    if (res.ok) {
      geminiThinkingStyleCache.set(lowModel, thinkCandidates[0].style);
    } else if (res.status === 400 || res.status === 422) {
      for (let i = 1; i < thinkCandidates.length; i += 1) {
        const cand = thinkCandidates[i];
        res = await attemptGemini(cand.cfg, hasImage);
        if (res.ok) {
          geminiThinkingStyleCache.set(lowModel, cand.style);
          break;
        }
        if (res.status !== 400 && res.status !== 422) break;
      }
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptGemini(null, false);
      if (res.ok) {
        geminiThinkingStyleCache.set(lowModel, 'none');
        params.onVisionUnsupported?.();
      }
    }

    if (!res.ok) {
      throw new Error(
        res.error ||
          `Gemini respondió ${res.status}: ${(res.text || res.statusText).slice(0, 180)}`,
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
  },

  async streamTutor(
    config: AiConfig,
    params: StreamTutorParams,
    callbacks: StreamTutorCallbacks,
  ): Promise<string> {
    const {
      base,
      key,
      model,
      kind,
      level,
      maxTokens,
      temperature,
      reqTimeoutMs,
      callImages,
      hasImage,
    } = resolveTutorContext(config, params, 'chat');

    let fullText = '';
    const emit = (delta: string) => {
      if (!delta) return;
      fullText += delta;
      callbacks.onToken(delta, fullText);
    };

    const thinkCandidates = buildGeminiThinkingCandidates(model, level);
    const lowModel = model.toLowerCase();

    const attemptGeminiStream = async (
      thinkOverride: Record<string, unknown> | null,
      includeImage: boolean,
    ) => {
      fullText = '';
      let buf = '';
      const reserve =
        thinkOverride && typeof thinkOverride.thinkingBudget === 'number'
          ? thinkOverride.thinkingBudget
          : 0;
      const genConfig: Record<string, unknown> = {
        temperature,
        maxOutputTokens: thinkOverride ? maxTokens + reserve : maxTokens,
        responseMimeType: kind === 'reading' ? 'application/json' : 'text/plain',
      };
      if (thinkOverride) {
        genConfig.thinkingConfig = thinkOverride;
      }

      return runRawStream(
        {
          url: `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: params.systemPrompt }] },
            contents: buildGeminiContents(params, callImages, includeImage),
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

    let res = await attemptGeminiStream(thinkCandidates[0].cfg, hasImage);
    if (res.ok) {
      geminiThinkingStyleCache.set(lowModel, thinkCandidates[0].style);
    } else if (res.status === 400 || res.status === 422) {
      for (let i = 1; i < thinkCandidates.length; i += 1) {
        const cand = thinkCandidates[i];
        res = await attemptGeminiStream(cand.cfg, hasImage);
        if (res.ok) {
          geminiThinkingStyleCache.set(lowModel, cand.style);
          break;
        }
        if (res.status !== 400 && res.status !== 422) break;
      }
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && hasImage) {
      res = await attemptGeminiStream(null, false);
      if (res.ok) {
        geminiThinkingStyleCache.set(lowModel, 'none');
        params.onVisionUnsupported?.();
      }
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
  },

  async testConnection(config: AiConfig): Promise<AiConnectionTestResult> {
    const preset = AI_PROVIDER_PRESETS[config.provider];
    const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
    const key = sanitizeApiKeyInput(config.apiKey || config.apiKeysByProvider?.[config.provider]);
    try {
      const res = await aiRequest({
        url: `${base}/models?key=${encodeURIComponent(key)}`,
        method: 'GET',
        timeoutMs: 10000,
      });
      if (!res.ok) {
        return {
          ok: false,
          message: friendlyConnectionError(
            preset,
            base,
            res.status,
            `Gemini respondió con error (${res.status}).`,
          ),
        };
      }
      const json = JSON.parse(res.text || '{}') as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[];
      };
      const models = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter(
          (name) =>
            name &&
            !/(embedding|imagen|veo|tts|aqa|lyria|nano-banana|-image(?:-|$)|customtools)/i.test(
              name,
            ),
        )
        .slice(0, 30);
      return {
        ok: true,
        message: `Conectado a Google Gemini (${models.length || preset.suggestedModels.length} modelos listos).`,
        models,
      };
    } catch {
      return {
        ok: false,
        message: `No se pudo comprobar la conexión con ${preset.name}.`,
      };
    }
  },
};
