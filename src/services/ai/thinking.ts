import type { AiProviderId, AiThinkingLevel } from '../../types/app';
import type { CallTutorParams } from './adapters/types';

export function collectTutorImages(
  params: Pick<CallTutorParams, 'images' | 'imageBase64' | 'imageMimeType'>,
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

export function getThinkingTokenBudget(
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

export function getThinkingReserveTokens(level: AiThinkingLevel): number {
  if (level === 'ultra') return 4096;
  if (level === 'high') return 2048;
  if (level === 'medium') return 1024;
  return 0;
}

export function getThinkingTimeoutMs(_level: AiThinkingLevel, _isLocal: boolean): number {
  // Sin límite de tiempo: la IA puede tardar lo que necesite (horas o días)
  return 0;
}

export function getGeminiThinkingConfig(
  model: string,
  level: AiThinkingLevel,
): Record<string, unknown> | null {
  const lowModel = model.toLowerCase();
  if (lowModel.includes('gemma-4')) {
    return { thinkingLevel: level === 'high' || level === 'ultra' ? 'high' : 'minimal' };
  }
  const isPro = lowModel.includes('pro');
  if (
    lowModel.includes('gemini-3') ||
    lowModel.includes('gemini-4') ||
    lowModel.includes('gemini-flash-latest') ||
    lowModel.includes('gemini-flash-lite-latest') ||
    lowModel.includes('gemini-pro-latest')
  ) {
    if (level === 'low') return { thinkingLevel: isPro ? 'low' : 'minimal' };
    if (level === 'medium') return { thinkingLevel: 'low' };
    return { thinkingLevel: 'high' };
  }
  if (lowModel.includes('gemini-2.5')) {
    if (level === 'low') return { thinkingBudget: isPro ? 128 : 0 };
    if (level === 'medium') return { thinkingBudget: 1024 };
    if (level === 'ultra') return { thinkingBudget: 16384 };
    return { thinkingBudget: 4096 };
  }
  return null;
}

export function getOpenAiReasoningEffort(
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
    return /(deepseek-r1|qwq|qwen3|gpt-oss|gemma-?4|reasoning)/i.test(model) ? apiEffort : null;
  }
  if (provider === 'xai') {
    return /(grok-3-mini|grok-4)/i.test(model) ? apiEffort : null;
  }
  if (provider === 'deepseek') {
    return /(reasoner|r1)/i.test(model) ? apiEffort : null;
  }
  return null;
}

export function getOptimalSampling(level: AiThinkingLevel): { temperature: number; top_p: number } {
  if (level === 'ultra') return { temperature: 0.4, top_p: 0.92 };
  if (level === 'high') return { temperature: 0.48, top_p: 0.92 };
  if (level === 'medium') return { temperature: 0.45, top_p: 0.92 };
  return { temperature: 0.35, top_p: 0.9 };
}
