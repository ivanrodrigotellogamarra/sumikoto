import type {
  AiAutoRoutePool,
  AiConfig,
  AiDiscoveredModel,
  AiModelFilterId,
  AiModelPricingTier,
  AiModelPrivacyTier,
  AiProviderId,
  CustomAiProviderEntry,
} from '../../types/app';
import { AI_PROVIDER_PRESETS, sanitizeApiKeyInput } from './presets';
import { getCatalogModelQuota } from './pricingQuota';
import type { LocalAiDiscovery } from './transport';

const NON_CHAT_AUTO_ROUTE_RE =
  /(whisper|tts|embedding|embed|dall-e|moderation|lyria|imagen|veo|sora|flux|stable-diffusion|rerank|transcribe|nano-banana|-image(?:-|$)|customtools)/i;

export const CLOUD_PROVIDER_IDS: readonly AiProviderId[] = [
  'gemini',
  'openrouter',
  'groq',
  'openai',
  'anthropic',
  'deepseek',
  'xai',
  'mistral',
] as const;

export const LOCAL_PROVIDER_IDS: readonly ('ollama' | 'lmstudio' | 'custom')[] = [
  'ollama',
  'lmstudio',
  'custom',
] as const;

export interface ProviderPrivacyMeta {
  tier: AiModelPrivacyTier;
  badge: string;
  note: string;
}

export const PROVIDER_PRIVACY_META: Record<AiProviderId, ProviderPrivacyMeta> = {
  gemini: {
    tier: 'may_train_free',
    badge: 'Gratis puede entrenar',
    note: 'El nivel gratuito de Gemini API puede usarse para mejorar el producto; el nivel de pago no entrena.',
  },
  openrouter: {
    tier: 'zdr_varies',
    badge: 'ZDR / Gratis varía',
    note: 'Según el modelo y proveedor final en OpenRouter; los modelos :free pueden registrar/entrenar.',
  },
  groq: {
    tier: 'no_train',
    badge: 'No entrena (API)',
    note: 'Los datos enviados por API no se usan para entrenar modelos.',
  },
  openai: {
    tier: 'no_train',
    badge: 'No entrena (API)',
    note: 'OpenAI no entrena sus modelos con datos enviados vía API.',
  },
  anthropic: {
    tier: 'no_train',
    badge: 'No entrena (API)',
    note: 'Anthropic no entrena sus modelos con datos enviados vía API.',
  },
  deepseek: {
    tier: 'no_train',
    badge: 'No entrena (API)',
    note: 'Uso de API sujeto a política comercial sin entrenamiento por defecto.',
  },
  xai: {
    tier: 'no_train',
    badge: 'No entrena (API)',
    note: 'Los datos enviados por API no se usan para entrenamiento por defecto.',
  },
  mistral: {
    tier: 'no_train',
    badge: 'No entrena (API)',
    note: 'La API comercial de Mistral no entrena con tus prompts.',
  },
  ollama: {
    tier: 'no_train',
    badge: 'No entrena (Local)',
    note: 'Corre 100 % en tu equipo sin enviar datos a internet.',
  },
  lmstudio: {
    tier: 'no_train',
    badge: 'No entrena (Local)',
    note: 'Corre 100 % en tu equipo o red local sin enviar datos a la nube.',
  },
  custom: {
    tier: 'no_train',
    badge: 'No entrena (Local)',
    note: 'Servidor local o LAN (Apple MLX, vLLM, llama.cpp u otro endpoint propio).',
  },
};

export const AUTO_ROUTE_POOL_META: readonly {
  id: AiAutoRoutePool;
  label: string;
  desc: string;
}[] = [
  { id: 'all', label: 'Todos', desc: 'Nube (Gratis y De pago) + Locales' },
  { id: 'free', label: 'Gratis', desc: 'Solo modelos gratuitos en la nube + Locales' },
  { id: 'paid', label: 'De pago', desc: 'Solo modelos de pago en la nube' },
  { id: 'local', label: 'Locales', desc: 'Solo modelos en tu PC o red local' },
] as const;

export const MODEL_FILTER_ITEMS: readonly { id: AiModelFilterId; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'local', label: 'Locales' },
  { id: 'free', label: 'Gratis' },
  { id: 'paid', label: 'De pago' },
  { id: 'no_train', label: 'No entrena' },
  { id: 'vision', label: 'Visión' },
] as const;

export interface ClassifiedAiModel {
  id: string;
  displayName: string;
  provider: AiProviderId;
  pricingTier: AiModelPricingTier;
  priceBadge: string;
  isFree: boolean;
  isLocal: boolean;
  privacyTier: AiModelPrivacyTier;
  privacyBadge: string;
  supportsVision: boolean;
  supportsReasoning: boolean;
  isFast: boolean;
  inputPricePer1M: number;
  outputPricePer1M: number;
  contextWindow?: number;
}

const VISION_MODEL_RE =
  /(vision|vl\b|-vl|pixtral|llava|minicpm-v|gemma-?3|gemma-?4|gemini-(1\.5|2\.|2\.5|3)|gpt-4o|gpt-4\.1|gpt-5|claude-(3-5|3-7|3\.5|3\.7|sonnet-4|opus-4|haiku-4|4)|grok-(2-vision|3|4)|qwen[0-9.]*-vl|llama-?(3\.2.*vision|4)|nemotron.*vl|openrouter\/free)/i;

const REASONING_MODEL_RE =
  /(reasoner|thinking|\br1\b|\bo1\b|\bo3\b|\bo4\b|2\.5-pro|3\.7-sonnet|opus|sonnet-4|gpt-5|large|70b|32b|31b|27b)/i;

const FAST_MODEL_RE =
  /(flash-lite|flash(?!.*pro)|\bmini\b|\bnano\b|\bhaiku\b|\binstant\b|\b(?:8b|7b|4b|3b|2b)\b|\bsmall\b|\bturbo\b|openrouter\/free)/i;

function formatCompactPrice(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '$0';
  if (val < 0.1) return `$${val.toFixed(2)}`;
  if (val < 10) return `$${Number(val.toFixed(2))}`;
  return `$${Math.round(val)}`;
}

function prettifyModelName(provider: AiProviderId, modelId: string, liveDisplayName?: string): string {
  if (liveDisplayName && liveDisplayName.trim()) return liveDisplayName.trim();
  const id = modelId.trim();
  if (id === 'openrouter/free') return 'Auto Gratis (OpenRouter Free)';
  if (provider === 'ollama' || provider === 'lmstudio' || provider === 'custom') return id;
  return id
    .replace(/^models\//, '')
    .replace(/:free$/, ' (Gratis)')
    .replace(/-latest$/, '');
}

export interface CustomModelClassifyMeta {
  isLocal?: boolean;
  pricingHint?: CustomAiProviderEntry['pricingHint'];
  privacyNote?: string;
}

export function classifyAiModel(
  provider: AiProviderId,
  modelId: string,
  liveMeta?: AiDiscoveredModel,
  customMeta?: CustomModelClassifyMeta,
): ClassifiedAiModel {
  const cleanId = (modelId || '').trim();
  const low = cleanId.toLowerCase();
  const preset = AI_PROVIDER_PRESETS[provider];
  const isLocal =
    customMeta?.isLocal !== undefined
      ? customMeta.isLocal
      : customMeta?.pricingHint
        ? customMeta.pricingHint === 'local'
        : Boolean(preset?.isLocal) || provider === 'custom';
  const catalog = getCatalogModelQuota(provider, cleanId);

  const inputPricePer1M =
    typeof liveMeta?.inputPricePer1M === 'number' && Number.isFinite(liveMeta.inputPricePer1M)
      ? Math.max(0, liveMeta.inputPricePer1M)
      : catalog.inputPricePer1M;
  const outputPricePer1M =
    typeof liveMeta?.outputPricePer1M === 'number' && Number.isFinite(liveMeta.outputPricePer1M)
      ? Math.max(0, liveMeta.outputPricePer1M)
      : catalog.outputPricePer1M;

  let pricingTier: AiModelPricingTier = 'paid';
  let isFree = false;
  let priceBadge = 'De pago';

  if (isLocal) {
    pricingTier = 'local';
    isFree = true;
    priceBadge = 'Gratis (Local)';
  } else if (
    liveMeta?.isFreeLive === true ||
    low.endsWith(':free') ||
    (provider === 'openrouter' && low === 'openrouter/free') ||
    (inputPricePer1M === 0 && outputPricePer1M === 0 && liveMeta?.inputPricePer1M !== undefined) ||
    customMeta?.pricingHint === 'free'
  ) {
    pricingTier = 'free';
    isFree = true;
    priceBadge = 'Gratis ($0)';
  } else if (
    provider === 'gemini' ||
    provider === 'groq' ||
    customMeta?.pricingHint === 'free_tier'
  ) {
    pricingTier = 'free_tier';
    isFree = true;
    priceBadge =
      inputPricePer1M > 0
        ? `Capa gratis · ${formatCompactPrice(inputPricePer1M)}/${formatCompactPrice(outputPricePer1M)}`
        : 'Capa gratis';
  } else {
    pricingTier = 'paid';
    isFree = false;
    priceBadge =
      inputPricePer1M > 0 || outputPricePer1M > 0
        ? `De pago · ${formatCompactPrice(inputPricePer1M)}/${formatCompactPrice(outputPricePer1M)}`
        : 'De pago';
  }

  let privacyTier: AiModelPrivacyTier = PROVIDER_PRIVACY_META[provider]?.tier ?? 'no_train';
  let privacyBadge = 'No entrena';

  if (isLocal) {
    privacyTier = 'no_train';
    privacyBadge = 'No entrena (Local)';
  } else if (provider === 'custom' && customMeta?.privacyNote) {
    privacyTier = /puede entrenar|depende|varía/i.test(customMeta.privacyNote)
      ? 'zdr_varies'
      : 'no_train';
    privacyBadge = customMeta.privacyNote;
  } else if (provider === 'openrouter') {
    if (isFree) {
      privacyTier = 'may_train_free';
      privacyBadge = 'Puede entrenar (Gratis)';
    } else {
      privacyTier = 'no_train';
      privacyBadge = 'No entrena';
    }
  } else if (provider === 'gemini') {
    privacyTier = 'may_train_free';
    privacyBadge = 'Puede entrenar (Gratis)';
  } else {
    privacyTier = 'no_train';
    privacyBadge = 'No entrena';
  }

  const supportsVision =
    typeof liveMeta?.supportsVision === 'boolean'
      ? liveMeta.supportsVision
      : VISION_MODEL_RE.test(cleanId);
  const supportsReasoning = REASONING_MODEL_RE.test(cleanId);
  const isFast = FAST_MODEL_RE.test(cleanId);

  return {
    id: cleanId,
    displayName: prettifyModelName(provider, cleanId, liveMeta?.displayName),
    provider,
    pricingTier,
    priceBadge,
    isFree,
    isLocal,
    privacyTier,
    privacyBadge,
    supportsVision,
    supportsReasoning,
    isFast,
    inputPricePer1M,
    outputPricePer1M,
    contextWindow: liveMeta?.contextWindow ?? catalog.contextWindow,
  };
}

export function matchesModelFilter(model: ClassifiedAiModel, filter: AiModelFilterId): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'local':
      return model.isLocal;
    case 'free':
      return model.isFree;
    case 'paid':
      return !model.isFree && !model.isLocal;
    case 'no_train':
      return model.privacyTier === 'no_train';
    case 'vision':
      return model.supportsVision;
    default:
      return true;
  }
}

export function groupModelsByPrice(models: ClassifiedAiModel[]): {
  freeModels: ClassifiedAiModel[];
  paidModels: ClassifiedAiModel[];
} {
  const freeModels: ClassifiedAiModel[] = [];
  const paidModels: ClassifiedAiModel[] = [];
  for (const m of models) {
    if (m.isFree) freeModels.push(m);
    else paidModels.push(m);
  }
  return { freeModels, paidModels };
}

export function getProviderApiKey(config: AiConfig, provider: AiProviderId): string {
  const fromMap = sanitizeApiKeyInput(config.apiKeysByProvider?.[provider]);
  if (fromMap) return fromMap;
  if (config.provider === provider) {
    const direct = sanitizeApiKeyInput(config.apiKey);
    if (direct) return direct;
  }
  return '';
}

export function getProviderModelEntries(
  config: AiConfig,
  provider: AiProviderId,
  localServers?: LocalAiDiscovery[],
): AiDiscoveredModel[] {
  const preset = AI_PROVIDER_PRESETS[provider];
  const saved = config.modelsByProvider?.[provider];
  const localMatch = localServers?.find((s) => s.provider === provider);
  const baseList: AiDiscoveredModel[] =
    saved && saved.length > 0
      ? saved
      : localMatch && localMatch.models.length > 0
        ? localMatch.models.map((id) => ({ id }))
        : preset.suggestedModels.map((id) => ({ id }));

  const seen = new Set<string>();
  const out: AiDiscoveredModel[] = [];
  for (const item of baseList) {
    const id = item.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ ...item, id });
  }
  if (config.provider === provider && config.model.trim() && !seen.has(config.model.trim())) {
    out.unshift({ id: config.model.trim() });
  }
  return out;
}

export function pickBestDefaultModel(
  provider: AiProviderId,
  models: AiDiscoveredModel[],
): string {
  const preset = AI_PROVIDER_PRESETS[provider];
  if (!models || models.length === 0) return preset.defaultModel;
  const ids = models.map((m) => m.id);
  if (ids.includes(preset.defaultModel)) return preset.defaultModel;
  if (provider === 'openrouter') {
    if (ids.includes('openrouter/free')) return 'openrouter/free';
    const firstFree = ids.find((id) => id.endsWith(':free'));
    if (firstFree) return firstFree;
  }
  const preferred = ids.find((id) =>
    /(gemini-2\.5-flash|gpt-4o-mini|gpt-4\.1-mini|claude-3-5-haiku|llama-3\.3-70b|deepseek-chat|qwen2\.5|mistral-small)/i.test(
      id,
    ),
  );
  return preferred ?? ids[0];
}

export function isRateLimitOrQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b(429|503|rate[_\s-]*limit|quota|too many requests|resource_exhausted|limit reached|insufficient_quota|credit|overloaded)\b/i.test(
    msg,
  );
}

export type AutoRouteTask = 'chat' | 'vision' | 'analysis' | 'code' | 'fast';

const FAST_CANDIDATE_RE =
  /(flash-lite|flash(?!.*pro)|\bmini\b|\bnano\b|\bhaiku\b|\binstant\b|\b(?:8b|7b|4b|3b|2b)\b|\bsmall\b|26b)/i;
const ULTRA_FAST_RE = /(flash-lite|\bmini\b|\bnano\b|\bhaiku\b|\binstant\b)/i;
const HEAVY_MODEL_RE =
  /(pro\b|opus|reasoner|-r1\b|\br1\b|70b|72b|120b|405b|max\b|ultra\b|large\b|gemma-4-31b)/i;
const CODE_STRONG_RE =
  /(codex|coder|sonnet|claude|gpt-4\.1|gpt-5|deepseek|qwen|pro\b|gemini-2\.5-pro|gemini-3|31b)/i;
const TINY_MODEL_RE = /(lite|\bnano\b|\b(?:3b|4b|2b)\b)/i;
const BALANCED_CHAT_RE =
  /(flash(?!-lite)|gpt-4o-mini|gpt-4\.1-mini|haiku|deepseek-chat|mistral-small|gemma-4-26b|openrouter\/free)/i;
const UNSTABLE_ALIAS_RE = /(-latest|-preview|-exp)/i;

export function resolveAutoRouteCandidates(
  config: AiConfig,
  task: AutoRouteTask = 'chat',
  localServers?: LocalAiDiscovery[],
): AiConfig[] {
  const pool: AiAutoRoutePool = config.autoRoutePool ?? 'all';
  const candidates: { cfg: AiConfig; score: number }[] = [];
  const seen = new Set<string>();

  const pushCandidate = (
    provider: AiProviderId,
    modelMeta: AiDiscoveredModel,
    apiKey: string,
    baseUrl: string,
    customEntry?: CustomAiProviderEntry,
  ) => {
    if (NON_CHAT_AUTO_ROUTE_RE.test(modelMeta.id)) return;
    const dedupeKey = `${provider}|${customEntry?.id ?? ''}|${modelMeta.id}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    const classified = classifyAiModel(
      provider,
      modelMeta.id,
      modelMeta,
      customEntry
        ? {
            isLocal: customEntry.pricingHint === 'local',
            pricingHint: customEntry.pricingHint,
            privacyNote: customEntry.privacyNote,
          }
        : undefined,
    );
    if (pool === 'free' && !classified.isFree) return;
    if (pool === 'paid' && (classified.isLocal || classified.isFree)) return;
    if (pool === 'local' && !classified.isLocal) return;

    const idLow = modelMeta.id.toLowerCase();
    const isStableGa = !UNSTABLE_ALIAS_RE.test(idLow);
    const isFastMatch = classified.isFast || FAST_CANDIDATE_RE.test(idLow);
    const isHeavyMatch = HEAVY_MODEL_RE.test(idLow);
    const isTinyMatch = TINY_MODEL_RE.test(idLow);

    let score = 0;
    if (task === 'fast') {
      if (isFastMatch) score += 36;
      if (ULTRA_FAST_RE.test(idLow)) score += 6;
      if (isHeavyMatch && !ULTRA_FAST_RE.test(idLow)) score -= 25;
      if (isStableGa) score += 6;
    } else if (task === 'vision') {
      score += classified.supportsVision ? 55 : -60;
      if (isFastMatch) score += 10;
    } else if (task === 'code') {
      if (CODE_STRONG_RE.test(idLow)) score += 38;
      if (classified.supportsReasoning) score += 14;
      if (isTinyMatch) score -= 15;
    } else if (task === 'analysis') {
      if (isHeavyMatch || classified.supportsReasoning) score += 40;
      if (isTinyMatch) score -= 18;
    } else {
      if (BALANCED_CHAT_RE.test(idLow)) score += 24;
      else score += isFastMatch ? 14 : 10;
      if (isStableGa) score += 5;
    }

    // Desempate suave por preferencia del usuario sin sobrescribir la idoneidad por tarea
    if (provider === config.provider && (!customEntry || config.activeCustomProviderId === customEntry.id)) {
      score += 6;
      if (modelMeta.id === config.model) score += 4;
    }
    if (pool === 'all' && !classified.isLocal) score += 8;
    if (pool === 'all' && classified.isFree) score += 6;
    if (classified.privacyTier === 'no_train') score += 3;

    candidates.push({
      cfg: {
        ...config,
        provider,
        apiKey,
        baseUrl,
        model: modelMeta.id,
        ...(customEntry ? { activeCustomProviderId: customEntry.id } : {}),
      },
      score,
    });
  };

  for (const pid of CLOUD_PROVIDER_IDS) {
    const key = getProviderApiKey(config, pid);
    if (!key) continue;
    const baseUrl =
      config.provider === pid && config.baseUrl.trim()
        ? config.baseUrl.trim()
        : AI_PROVIDER_PRESETS[pid].baseUrl;
    const entries = getProviderModelEntries(config, pid, localServers).slice(0, 12);
    for (const entry of entries) {
      pushCandidate(pid, entry, key, baseUrl);
    }
  }

  for (const pid of LOCAL_PROVIDER_IDS) {
    const localHit = localServers?.find((s) => s.provider === pid && s.models.length > 0);
    const configuredLocal = config.provider === pid || Boolean(config.localUrlsByProvider?.[pid]);
    if (!localHit && !configuredLocal) continue;
    const baseUrl =
      localHit?.baseUrl ||
      config.localUrlsByProvider?.[pid] ||
      (config.provider === pid && config.baseUrl.trim()) ||
      AI_PROVIDER_PRESETS[pid].baseUrl;
    const entries = getProviderModelEntries(config, pid, localServers).slice(0, 5);
    for (const entry of entries) {
      pushCandidate(pid, entry, getProviderApiKey(config, pid), baseUrl);
    }
  }

  for (const custom of config.customProviders ?? []) {
    if (!custom.baseUrl || !custom.models.length) continue;
    if (custom.pricingHint !== 'local' && !custom.apiKey.trim()) continue;
    for (const entry of custom.models.slice(0, 8)) {
      pushCandidate('custom', entry, custom.apiKey, custom.baseUrl, custom);
    }
  }

  if (candidates.length === 0) return [config];
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c) => c.cfg);
}

export function formatShortModelDesc(
  provider: AiProviderId,
  modelId: string,
  liveMeta?: AiDiscoveredModel,
): string {
  const info = classifyAiModel(provider, modelId, liveMeta);
  const parts: string[] = [info.priceBadge];
  if (info.supportsVision) parts.push('Visión');
  else if (info.supportsReasoning) parts.push('Análisis');
  else if (info.isFast) parts.push('Rápido');
  return parts.join(' · ');
}
