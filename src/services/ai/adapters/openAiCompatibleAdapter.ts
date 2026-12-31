import type { AiConfig } from '../../../types/app';
import { AI_PROVIDER_PRESETS, sanitizeApiKeyInput, type AiProviderPreset } from '../presets';
import { transcribeWithWhisper } from '../sttClient';
import { getOpenAiReasoningEffort, getThinkingReserveTokens } from '../thinking';
import { aiRequest, NON_CHAT_MODEL_RE, runRawStream } from '../transport';
import {
  friendlyConnectionError,
  resolveTutorContext,
  type AiChatTurn,
  type AiConnectionTestResult,
  type AiProviderAdapter,
  type CallTutorParams,
  type StreamTutorCallbacks,
  type StreamTutorParams,
} from './types';

// Si hay audio en OpenAI/Groq sin transcripción previa, transcribimos con Whisper
async function maybeTranscribeAudio(
  config: AiConfig,
  params: CallTutorParams,
): Promise<AiChatTurn[]> {
  if (!params.audioBase64 || (config.provider !== 'openai' && config.provider !== 'groq')) {
    return params.messages;
  }
  const stt = await transcribeWithWhisper(
    config,
    params.audioBase64,
    params.audioMimeType || 'audio/webm',
  );
  if (stt?.ok && stt.text) {
    return params.messages.map((m, idx) =>
      idx === params.messages.length - 1 && m.role === 'user'
        ? {
            ...m,
            text: `${m.text ? `${m.text}\n` : ''}[Audio transcrito del usuario]: ${stt.text}`,
          }
        : m,
    );
  }
  return params.messages;
}

function formatOpenAiHttpError(
  preset: AiProviderPreset,
  status: number,
  bodyText: string,
  key: string,
): string {
  if (
    preset.id === 'openrouter' &&
    (status === 401 || status === 403) &&
    (!key.startsWith('sk-or-') ||
      /Missing Authentication header|No cookie auth|User not found/i.test(bodyText))
  ) {
    return 'OpenRouter rechazó la clave (HTTP 401): la API Key guardada no es una clave válida de OpenRouter (debe empezar por "sk-or-v1-"). Abre «Conectar IA y voz» y vuelve a pegar tu clave (si es de otra empresa, ahora se detectará correctamente).';
  }
  if (status === 401 || status === 403) {
    return `${preset.name} rechazó la API Key (HTTP ${status}). Revisa o vuelve a pegar tu clave en «Conectar IA y voz».`;
  }
  return `${preset.name} respondió ${status}: ${(bodyText || '').slice(0, 180)}`;
}

function buildOpenAiHeaders(config: AiConfig, key: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://sumikoto.local';
    headers['X-Title'] = 'SUMIKOTO';
  }
  return headers;
}

function buildOpenAiMessages(
  systemPrompt: string,
  messagesToSend: AiChatTurn[],
  callImages: { base64: string; mimeType: string }[],
  includeImage: boolean,
) {
  const hasImage = callImages.length > 0;
  return [
    { role: 'system', content: systemPrompt },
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
  ];
}

// OpenAI, OpenRouter, Groq, DeepSeek, xAI, Mistral, LM Studio, Custom
export const openAiCompatibleAdapter: AiProviderAdapter = {
  protocol: 'openai_compatible',

  async callTutor(config: AiConfig, params: CallTutorParams): Promise<string> {
    const {
      preset,
      base,
      key,
      model,
      level,
      maxTokens,
      sampling,
      temperature,
      reqTimeoutMs,
      callImages,
      hasImage,
    } = resolveTutorContext(config, params, 'reading');

    const messagesToSend = await maybeTranscribeAudio(config, params);
    const headers = buildOpenAiHeaders(config, key);
    const reasoningEffort = getOpenAiReasoningEffort(config.provider, model, level);

    const attemptOpenAi = (
      includeReasoning: boolean,
      includeImage: boolean,
      effortOverride?: string,
    ) => {
      const effectiveEffort = effortOverride ?? reasoningEffort;
      const bodyObj: Record<string, unknown> = {
        model,
        temperature,
        top_p: sampling.top_p,
        max_tokens:
          includeReasoning && effectiveEffort && effectiveEffort !== 'none'
            ? maxTokens + getThinkingReserveTokens(level)
            : maxTokens,
        messages: buildOpenAiMessages(
          params.systemPrompt,
          messagesToSend,
          callImages,
          includeImage,
        ),
      };
      if (includeReasoning && effectiveEffort) {
        bodyObj.reasoning_effort = effectiveEffort;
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
    let usedImage = hasImage;
    if (!res.ok && (res.status === 400 || res.status === 422) && reasoningEffort) {
      res = await attemptOpenAi(false, usedImage);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && usedImage) {
      res = await attemptOpenAi(false, false);
      if (res.ok) {
        usedImage = false;
        params.onVisionUnsupported?.();
      }
    }

    if (!res.ok) {
      throw new Error(
        res.error || formatOpenAiHttpError(preset, res.status, res.text || res.statusText, key),
      );
    }
    const parseCallJson = (rawText: string) =>
      JSON.parse(rawText || '{}') as {
        choices?: { message?: { content?: string } }[];
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
          cost?: number;
        };
      };
    let json = parseCallJson(res.text || '');
    let text = json.choices?.[0]?.message?.content?.trim();
    if (
      !text &&
      (config.provider === 'lmstudio' || config.provider === 'custom') &&
      reasoningEffort &&
      reasoningEffort !== 'none'
    ) {
      const retryRes = await attemptOpenAi(true, usedImage, 'none');
      if (retryRes.ok) {
        json = parseCallJson(retryRes.text || '');
        text = json.choices?.[0]?.message?.content?.trim();
      }
    }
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
    if (!text) throw new Error(`${preset.name} devolvió una respuesta vacía.`);
    return text;
  },

  async streamTutor(
    config: AiConfig,
    params: StreamTutorParams,
    callbacks: StreamTutorCallbacks,
  ): Promise<string> {
    const {
      preset,
      base,
      key,
      model,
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

    const messagesToSend = await maybeTranscribeAudio(config, params);
    const headers = buildOpenAiHeaders(config, key);
    const reasoningEffort = getOpenAiReasoningEffort(config.provider, model, level);

    const attemptOpenAiStream = async (
      includeReasoning: boolean,
      includeImage: boolean,
      includeUsage = true,
      effortOverride?: string,
    ) => {
      fullText = '';
      let buf = '';
      const effectiveEffort = effortOverride ?? reasoningEffort;
      const bodyObj: Record<string, unknown> = {
        model,
        stream: true,
        max_tokens:
          includeReasoning && effectiveEffort && effectiveEffort !== 'none'
            ? maxTokens + getThinkingReserveTokens(level)
            : maxTokens,
        temperature,
        messages: buildOpenAiMessages(
          params.systemPrompt,
          messagesToSend,
          callImages,
          includeImage,
        ),
      };
      if (includeUsage) {
        bodyObj.stream_options = { include_usage: true };
      }
      if (includeReasoning && effectiveEffort) {
        bodyObj.reasoning_effort = effectiveEffort;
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

    const wantUsage = Boolean(callbacks.onUsage);
    let usedImage = hasImage;
    let res = await attemptOpenAiStream(Boolean(reasoningEffort), usedImage, wantUsage);
    if (!res.ok && (res.status === 400 || res.status === 422) && wantUsage) {
      res = await attemptOpenAiStream(Boolean(reasoningEffort), usedImage, false);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && reasoningEffort) {
      res = await attemptOpenAiStream(false, usedImage, false);
    }
    if (!res.ok && (res.status === 400 || res.status === 422) && usedImage) {
      res = await attemptOpenAiStream(false, false, false);
      if (res.ok) {
        usedImage = false;
        params.onVisionUnsupported?.();
      }
    }
    if (!res.ok) {
      throw new Error(
        res.error || formatOpenAiHttpError(preset, res.status, res.text || '', key),
      );
    }
    if (
      !fullText &&
      !callbacks.signal?.aborted &&
      (config.provider === 'lmstudio' || config.provider === 'custom') &&
      reasoningEffort &&
      reasoningEffort !== 'none'
    ) {
      const retryRes = await attemptOpenAiStream(true, usedImage, wantUsage, 'none');
      if (retryRes.ok && fullText) {
        return fullText.trim();
      }
    }
    if (!fullText && !callbacks.signal?.aborted) {
      throw new Error(`${preset.name} devolvió una respuesta vacía.`);
    }
    return fullText.trim();
  },

  async testConnection(config: AiConfig): Promise<AiConnectionTestResult> {
    const preset = AI_PROVIDER_PRESETS[config.provider];
    const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
    const key = sanitizeApiKeyInput(config.apiKey || config.apiKeysByProvider?.[config.provider]);
    try {
      const headers: Record<string, string> = {};
      if (key) headers.Authorization = `Bearer ${key}`;
      if (config.provider === 'openrouter') {
        const authRes = await aiRequest({
          url: `${base}/auth/key`,
          method: 'GET',
          headers,
          timeoutMs: 10000,
        });
        if (!authRes.ok) {
          return {
            ok: false,
            message: friendlyConnectionError(
              preset,
              base,
              authRes.status,
              `${preset.name} respondió con error (${authRes.status}).`,
            ),
          };
        }
      }
      const res = await aiRequest({
        url: `${base}/models`,
        method: 'GET',
        headers,
        timeoutMs: 10000,
      });
      if (!res.ok) {
        return {
          ok: false,
          message: friendlyConnectionError(
            preset,
            base,
            res.status,
            `${preset.name} respondió con error (${res.status}).`,
          ),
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
  },
};
