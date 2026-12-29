import type { AiConfig } from '../../../types/app';
import { AI_PROVIDER_PRESETS } from '../presets';
import { getThinkingReserveTokens } from '../thinking';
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

// Ollama nativo
export const ollamaAdapter: AiProviderAdapter = {
  protocol: 'ollama',

  async callTutor(config: AiConfig, params: CallTutorParams): Promise<string> {
    const {
      base,
      model,
      level,
      maxTokens,
      sampling,
      temperature,
      reqTimeoutMs,
      callImages,
      hasImage,
    } = resolveTutorContext(config, params, 'reading');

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
          temperature,
          top_p: sampling.top_p,
        },
        messages: [
          { role: 'system', content: params.systemPrompt },
          ...params.messages.map((m, idx) => {
            const isLastUser = m.role === 'user' && idx === params.messages.length - 1;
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
  },

  async streamTutor(
    config: AiConfig,
    params: StreamTutorParams,
    callbacks: StreamTutorCallbacks,
  ): Promise<string> {
    const { base, model, kind, level, maxTokens, temperature, reqTimeoutMs, callImages, hasImage } =
      resolveTutorContext(config, params, 'chat');

    let fullText = '';
    const emit = (delta: string) => {
      if (!delta) return;
      fullText += delta;
      callbacks.onToken(delta, fullText);
    };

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
          ...params.messages.map((m, idx) => {
            const isLastUser = m.role === 'user' && idx === params.messages.length - 1;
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
                  json.done_reason === 'length'
                    ? 'length'
                    : json.done_reason === 'stop'
                      ? 'stop'
                      : 'other',
                );
              }
              if (json.done && callbacks.onUsage && (json.prompt_eval_count || json.eval_count)) {
                const inp = Number(json.prompt_eval_count) || 0;
                const out = Number(json.eval_count) || 0;
                if (inp + out > 0) {
                  callbacks.onUsage({
                    inputTokens: inp,
                    outputTokens: out,
                    totalTokens: inp + out,
                  });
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
  },

  async testConnection(config: AiConfig): Promise<AiConnectionTestResult> {
    const preset = AI_PROVIDER_PRESETS[config.provider];
    const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
    try {
      const res = await aiRequest({
        url: `${base}/api/tags`,
        method: 'GET',
        timeoutMs: 4000,
      });
      if (!res.ok) {
        return {
          ok: false,
          message: friendlyConnectionError(
            preset,
            base,
            res.status,
            'No se pudo conectar con Ollama en tu PC.',
          ),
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
            message:
              'Ollama está abierto, pero aún no tiene modelos. Descarga uno (ej. ollama pull qwen2.5:7b).',
            models: [],
          };
    } catch {
      return {
        ok: false,
        message: `No se detectó ${preset.name} abierto en tu PC.`,
      };
    }
  },
};
