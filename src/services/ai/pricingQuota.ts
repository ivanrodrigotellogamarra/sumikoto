import type { AiConfig, AiModelQuotaInfo, AiProviderId } from '../../types/app';
import { AI_PROVIDER_PRESETS } from './presets';
import { aiRequest } from './transport';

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

export function getCatalogModelQuota(provider: AiProviderId, modelId: string): AiModelQuotaInfo {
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
      return {
        contextWindow: 1048576,
        inputPricePer1M: 1.25,
        outputPricePer1M: 10,
        isLocal: false,
        source: 'catalog',
      };
    }
    if (m.includes('flash-lite')) {
      return {
        contextWindow: 1048576,
        inputPricePer1M: 0.1,
        outputPricePer1M: 0.4,
        isLocal: false,
        source: 'catalog',
      };
    }
    if (m.includes('2.0-flash')) {
      return {
        contextWindow: 1048576,
        inputPricePer1M: 0.1,
        outputPricePer1M: 0.4,
        isLocal: false,
        source: 'catalog',
      };
    }
    return {
      contextWindow: 1048576,
      inputPricePer1M: 0.3,
      outputPricePer1M: 2.5,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'openai') {
    if (m.includes('gpt-5-nano'))
      return {
        contextWindow: 400000,
        inputPricePer1M: 0.05,
        outputPricePer1M: 0.4,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('gpt-5-mini'))
      return {
        contextWindow: 400000,
        inputPricePer1M: 0.25,
        outputPricePer1M: 2,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('gpt-5'))
      return {
        contextWindow: 400000,
        inputPricePer1M: 1.25,
        outputPricePer1M: 10,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('gpt-4.1-nano'))
      return {
        contextWindow: 1048576,
        inputPricePer1M: 0.1,
        outputPricePer1M: 0.4,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('gpt-4.1-mini'))
      return {
        contextWindow: 1048576,
        inputPricePer1M: 0.4,
        outputPricePer1M: 1.6,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('gpt-4.1'))
      return {
        contextWindow: 1048576,
        inputPricePer1M: 2,
        outputPricePer1M: 8,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('gpt-4o-mini'))
      return {
        contextWindow: 128000,
        inputPricePer1M: 0.15,
        outputPricePer1M: 0.6,
        isLocal: false,
        source: 'catalog',
      };
    return {
      contextWindow: 128000,
      inputPricePer1M: 2.5,
      outputPricePer1M: 10,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'anthropic') {
    if (m.includes('haiku'))
      return {
        contextWindow: 200000,
        inputPricePer1M: 0.8,
        outputPricePer1M: 4,
        isLocal: false,
        source: 'catalog',
      };
    if (m.includes('opus'))
      return {
        contextWindow: 200000,
        inputPricePer1M: 15,
        outputPricePer1M: 75,
        isLocal: false,
        source: 'catalog',
      };
    return {
      contextWindow: 200000,
      inputPricePer1M: 3,
      outputPricePer1M: 15,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'groq') {
    if (m.includes('70b'))
      return {
        contextWindow: 131072,
        inputPricePer1M: 0.59,
        outputPricePer1M: 0.79,
        isLocal: false,
        source: 'catalog',
      };
    return {
      contextWindow: 131072,
      inputPricePer1M: 0.05,
      outputPricePer1M: 0.08,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'deepseek') {
    if (m.includes('reasoner') || m.includes('r1')) {
      return {
        contextWindow: 128000,
        inputPricePer1M: 0.55,
        outputPricePer1M: 2.19,
        isLocal: false,
        source: 'catalog',
      };
    }
    return {
      contextWindow: 128000,
      inputPricePer1M: 0.27,
      outputPricePer1M: 1.1,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'xai') {
    if (m.includes('mini'))
      return {
        contextWindow: 131072,
        inputPricePer1M: 0.3,
        outputPricePer1M: 0.5,
        isLocal: false,
        source: 'catalog',
      };
    return {
      contextWindow: 131072,
      inputPricePer1M: 3,
      outputPricePer1M: 15,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'mistral') {
    if (m.includes('large'))
      return {
        contextWindow: 128000,
        inputPricePer1M: 2,
        outputPricePer1M: 6,
        isLocal: false,
        source: 'catalog',
      };
    return {
      contextWindow: 128000,
      inputPricePer1M: 0.1,
      outputPricePer1M: 0.3,
      isLocal: false,
      source: 'catalog',
    };
  }

  if (provider === 'custom') {
    return {
      contextWindow: 32768,
      inputPricePer1M: 0,
      outputPricePer1M: 0,
      isLocal: true,
      source: 'catalog',
    };
  }

  return {
    contextWindow: 128000,
    inputPricePer1M: 0.5,
    outputPricePer1M: 1.5,
    isLocal: false,
    source: 'catalog',
  };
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
            inputPricePer1M:
              Number.isFinite(pIn) && pIn >= 0 ? pIn * 1_000_000 : next.inputPricePer1M,
            outputPricePer1M:
              Number.isFinite(pOut) && pOut >= 0 ? pOut * 1_000_000 : next.outputPricePer1M,
            source: 'live',
          };
        }
      }
      if (keyRes && keyRes.ok && keyRes.text) {
        const kj = JSON.parse(keyRes.text) as {
          data?: { limit?: number | null; limit_remaining?: number | null };
        };
        if (kj.data) {
          next.accountLimitUsd = typeof kj.data.limit === 'number' ? kj.data.limit : null;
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
