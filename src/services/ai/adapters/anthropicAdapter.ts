import type { AiConfig } from '../../../types/app';
import { AI_PROVIDER_PRESETS } from '../presets';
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

function buildAnthropicMessages(
  params: CallTutorParams,
  callImages: { base64: string; mimeType: string }[],
  includeImage: boolean,
) {
  const hasImage = callImages.length > 0;
  return params.messages.map((m, idx) => {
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
  });
}

// Anthropic Claude
export const anthropicAdapter: AiProviderAdapter = {
  protocol: 'anthropic',

  async callTutor(config: AiConfig, params: CallTutorParams): Promise<string> {
    const { base, key, model, level, maxTokens, reqTimeoutMs, callImages, hasImage } =
      resolveTutorContext(config, params, 'reading');

    const supportsAnthropicThinking =
      level !== 'low' && /(claude-(3-7|sonnet-4|opus-4|haiku-4|4))/i.test(model);
    const thinkingBudget = level === 'ultra' ? 10240 : level === 'high' ? 3072 : 1024;

    const attemptAnthropic = (includeThinking: boolean, includeImage: boolean) => {
      const bodyObj: Record<string, unknown> = {
        model,
        max_tokens: includeThinking ? maxTokens + thinkingBudget : Math.max(1024, maxTokens),
        system: params.systemPrompt,
        messages: buildAnthropicMessages(params, callImages, includeImage),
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
        res.error ||
          `Anthropic respondió ${res.status}: ${(res.text || res.statusText).slice(0, 180)}`,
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
  },

  async streamTutor(
    config: AiConfig,
    params: StreamTutorParams,
    callbacks: StreamTutorCallbacks,
  ): Promise<string> {
    const { base, key, model, level, maxTokens, reqTimeoutMs, callImages, hasImage } =
      resolveTutorContext(config, params, 'chat');

    let fullText = '';
    const emit = (delta: string) => {
      if (!delta) return;
      fullText += delta;
      callbacks.onToken(delta, fullText);
    };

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
        max_tokens: includeThinking ? maxTokens + thinkingBudget : maxTokens,
        stream: true,
        system: params.systemPrompt,
        messages: buildAnthropicMessages(params, callImages, includeImage),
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
              if (
                json.type === 'message_delta' &&
                json.delta?.stop_reason &&
                callbacks.onFinishReason
              ) {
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
  },

  async testConnection(config: AiConfig): Promise<AiConnectionTestResult> {
    const preset = AI_PROVIDER_PRESETS[config.provider];
    const base = (config.baseUrl || preset.baseUrl).replace(/\/+$/, '');
    const key = config.apiKey.trim();
    const model = config.model.trim() || preset.defaultModel;
    try {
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
          message: friendlyConnectionError(
            preset,
            base,
            res.status,
            `Anthropic respondió con error (${res.status}).`,
          ),
        };
      }
      return {
        ok: true,
        message: `Conectado a Anthropic (${model}).`,
        models: preset.suggestedModels,
      };
    } catch {
      return {
        ok: false,
        message: `No se pudo comprobar la conexión con ${preset.name}.`,
      };
    }
  },
};
