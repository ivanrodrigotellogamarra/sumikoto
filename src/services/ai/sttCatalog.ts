import type { AiSttQuality } from '../../types/ai';

export interface SttModelMeta {
  id: AiSttQuality;
  shortLabel: string;
  sidebarLabel: string;
  setupLabel: string;
  scope: 'auto' | 'ja_es' | 'ja' | 'es';
  sizeHint?: string;
  heavyOn8Gb?: boolean;
}

export const STT_MODEL_CATALOG: readonly SttModelMeta[] = [
  {
    id: 'auto',
    shortLabel: 'Automático',
    sidebarLabel: 'Oído: Automático (recomendado)',
    setupLabel: 'Automático · elige el mejor para ES/JP y tu RAM',
    scope: 'auto',
  },
  {
    id: 'cohere_nano',
    shortLabel: 'Cohere 2 Nano',
    sidebarLabel: 'Oído: Cohere 2 Nano (JA+ES · ~540 MB)',
    setupLabel: 'Cohere Transcribe 2 Nano (JA+ES · ~540 MB · mínimas alucinaciones)',
    scope: 'ja_es',
    sizeHint: '~540 MB',
  },
  {
    id: 'cohere',
    shortLabel: 'Cohere 2 (2B)',
    sidebarLabel: 'Oído: Cohere 2 2B (JA+ES · ~2.4 GB)',
    setupLabel: 'Cohere Transcribe 2 2B (JA+ES · ~2.4 GB · máxima precisión)',
    scope: 'ja_es',
    sizeHint: '~2.4 GB',
    heavyOn8Gb: true,
  },
  {
    id: 'qwen3_asr',
    shortLabel: 'Qwen3-ASR 0.6B',
    sidebarLabel: 'Oído: Qwen3-ASR 0.6B (JA+ES · ~960 MB)',
    setupLabel: 'Qwen3-ASR 0.6B (JA+ES · ~960 MB · audio sucio/anime)',
    scope: 'ja_es',
    sizeHint: '~960 MB',
  },
  {
    id: 'qwen3_asr_large',
    shortLabel: 'Qwen3-ASR 1.7B',
    sidebarLabel: 'Oído: Qwen3-ASR 1.7B (JA+ES · ~1.5 GB)',
    setupLabel: 'Qwen3-ASR 1.7B 4-bit (JA+ES · ~1.5 GB)',
    scope: 'ja_es',
    sizeHint: '~1.5 GB',
    heavyOn8Gb: true,
  },
  {
    id: 'voxtral',
    shortLabel: 'Voxtral 4B RT',
    sidebarLabel: 'Oído: Voxtral 4B RT (JA+ES · ~3 GB RAM)',
    setupLabel: 'Voxtral Mini 4B Realtime 4-bit (JA+ES · ~3 GB RAM, pesado en 8 GB)',
    scope: 'ja_es',
    sizeHint: '~3.0 GB',
    heavyOn8Gb: true,
  },
  {
    id: 'anime_whisper',
    shortLabel: 'Anime-Whisper',
    sidebarLabel: 'Oído: Anime-Whisper (solo JP)',
    setupLabel: 'Anime-Whisper (solo japonés anime/juegos · bloquea español)',
    scope: 'ja',
    sizeHint: '~1.4 GB / 736 MB CPU',
  },
  {
    id: 'kotoba',
    shortLabel: 'Kotoba v2.0',
    sidebarLabel: 'Oído: Kotoba v2.0 (solo JP)',
    setupLabel: 'Kotoba-Whisper v2.0 (solo japonés real · bloquea español)',
    scope: 'ja',
    sizeHint: '~1.5 GB',
  },
  {
    id: 'parakeet_es',
    shortLabel: 'Parakeet TDT 0.6B',
    sidebarLabel: 'Oído: Parakeet TDT 0.6B (solo ES en voz)',
    setupLabel: 'Parakeet TDT 0.6B v3 (solo español en voz CPU ONNX · subtítulos JP vía auxiliar)',
    scope: 'es',
    sizeHint: '~630 MB ONNX',
  },
  {
    id: 'turbo',
    shortLabel: 'Large v3 Turbo',
    sidebarLabel: 'Oído: Large v3 Turbo (ES/JP · ~464 MB)',
    setupLabel: 'Whisper Large v3 Turbo (ES/JP · MLX GPU q4 en Mac)',
    scope: 'ja_es',
    sizeHint: '~464 MB',
  },
  {
    id: 'medium',
    shortLabel: 'Whisper Small',
    sidebarLabel: 'Oído: Small (ES/JP equilibrado)',
    setupLabel: 'Whisper Small (ES/JP · equilibrado)',
    scope: 'ja_es',
  },
  {
    id: 'fast',
    shortLabel: 'Whisper Base',
    sidebarLabel: 'Oído: Base (ES/JP ligero)',
    setupLabel: 'Whisper Base (ES/JP · ligero)',
    scope: 'ja_es',
  },
  {
    id: 'deep',
    shortLabel: 'Whisper Medium',
    sidebarLabel: 'Oído: Medium (ES/JP profundo)',
    setupLabel: 'Whisper Medium (ES/JP · profundo)',
    scope: 'ja_es',
  },
] as const;

export const STT_QUALITY_IDS: readonly AiSttQuality[] = STT_MODEL_CATALOG.map((m) => m.id);

const STT_QUALITY_SET = new Set<string>(STT_QUALITY_IDS);
const STT_MODEL_MAP = new Map<AiSttQuality, SttModelMeta>(STT_MODEL_CATALOG.map((m) => [m.id, m]));

export function isAiSttQuality(value: unknown): value is AiSttQuality {
  return typeof value === 'string' && STT_QUALITY_SET.has(value);
}

export function getSttModelMeta(id: AiSttQuality): SttModelMeta {
  return STT_MODEL_MAP.get(id) ?? STT_MODEL_CATALOG[0];
}

export function formatSttEngineBadge(engine?: string): string {
  if (!engine) return '';
  if (engine === 'mlx-whisper') return 'MLX GPU';
  if (engine.startsWith('mlx-audio:')) return 'MLX Audio';
  if (engine === 'onnx-asr') return 'ONNX CPU';
  if (engine === 'faster-whisper') return 'CPU int8';
  return engine;
}

export type SttModelFamilyId =
  | 'auto'
  | 'whisper'
  | 'cohere'
  | 'qwen3'
  | 'anime_whisper'
  | 'kotoba'
  | 'parakeet'
  | 'voxtral';

export type SttTierId = 'fast' | 'medium' | 'high';

export interface SttModelTier {
  id: SttTierId;
  label: string;
  quality: AiSttQuality;
  detail: string;
}

export interface SttModelFamilyMeta {
  id: SttModelFamilyId;
  label: string;
  sidebarLabel: string;
  badge: string;
  description: string;
  defaultQuality: AiSttQuality;
  tiers: readonly SttModelTier[];
}

export const STT_MODEL_FAMILIES: readonly SttModelFamilyMeta[] = [
  {
    id: 'auto',
    label: 'Automático',
    sidebarLabel: 'Oído: Automático',
    badge: 'Auto',
    description: 'Elige solo el mejor modelo para ES/JP según tu RAM y hardware.',
    defaultQuality: 'auto',
    tiers: [],
  },
  {
    id: 'whisper',
    label: 'Whisper',
    sidebarLabel: 'Oído: Whisper',
    badge: 'ES + JP',
    description: 'Clásico versátil en español y japonés.',
    defaultQuality: 'turbo',
    tiers: [
      {
        id: 'fast',
        label: 'Rápido',
        quality: 'fast',
        detail: 'Whisper Base · ~145 MB (más ligero)',
      },
      {
        id: 'medium',
        label: 'Medio',
        quality: 'medium',
        detail: 'Whisper Small · ~480 MB (equilibrado)',
      },
      {
        id: 'high',
        label: 'Alto',
        quality: 'turbo',
        detail: 'Whisper Large v3 Turbo · ~464 MB MLX / 850 MB CPU',
      },
    ],
  },
  {
    id: 'cohere',
    label: 'Cohere Transcribe 2',
    sidebarLabel: 'Oído: Cohere 2',
    badge: 'ES + JP',
    description: 'Mínimas alucinaciones en silencio; excelente en ES y JP.',
    defaultQuality: 'cohere_nano',
    tiers: [
      {
        id: 'fast',
        label: 'Rápido',
        quality: 'cohere_nano',
        detail: 'Nano 450M · ~540 MB (ideal en 8 GB RAM)',
      },
      {
        id: 'high',
        label: 'Alto',
        quality: 'cohere',
        detail: '2B · ~2.4 GB (máxima precisión)',
      },
    ],
  },
  {
    id: 'qwen3',
    label: 'Qwen3-ASR',
    sidebarLabel: 'Oído: Qwen3-ASR',
    badge: 'ES + JP',
    description: 'Sólido en japonés y audio sucio/anime.',
    defaultQuality: 'qwen3_asr',
    tiers: [
      {
        id: 'fast',
        label: 'Rápido',
        quality: 'qwen3_asr',
        detail: '0.6B · ~960 MB (ideal en 8 GB RAM)',
      },
      {
        id: 'high',
        label: 'Alto',
        quality: 'qwen3_asr_large',
        detail: '1.7B 4-bit · ~1.5 GB',
      },
    ],
  },
  {
    id: 'anime_whisper',
    label: 'Anime-Whisper',
    sidebarLabel: 'Oído: Anime-Whisper',
    badge: 'Solo JP',
    description: 'Solo japonés (anime y juegos) · bloquea español.',
    defaultQuality: 'anime_whisper',
    tiers: [],
  },
  {
    id: 'kotoba',
    label: 'Kotoba v2.0',
    sidebarLabel: 'Oído: Kotoba v2.0',
    badge: 'Solo JP',
    description: 'Solo japonés real hablado · bloquea español.',
    defaultQuality: 'kotoba',
    tiers: [],
  },
  {
    id: 'parakeet',
    label: 'Parakeet TDT',
    sidebarLabel: 'Oído: Parakeet TDT',
    badge: 'Solo ES',
    description: 'Solo español en voz (CPU ONNX ~630 MB) · subtítulos JP vía auxiliar.',
    defaultQuality: 'parakeet_es',
    tiers: [],
  },
  {
    id: 'voxtral',
    label: 'Voxtral 4B Realtime',
    sidebarLabel: 'Oído: Voxtral 4B',
    badge: 'ES + JP',
    description: 'Streaming ES + JP en 4-bit (~3 GB RAM, pesado en 8 GB).',
    defaultQuality: 'voxtral',
    tiers: [],
  },
] as const;

const STT_FAMILY_MAP = new Map<SttModelFamilyId, SttModelFamilyMeta>(
  STT_MODEL_FAMILIES.map((f) => [f.id, f]),
);

const QUALITY_TO_FAMILY_ID: Record<AiSttQuality, SttModelFamilyId> = {
  auto: 'auto',
  fast: 'whisper',
  medium: 'whisper',
  turbo: 'whisper',
  deep: 'whisper',
  cohere_nano: 'cohere',
  cohere: 'cohere',
  qwen3_asr: 'qwen3',
  qwen3_asr_large: 'qwen3',
  anime_whisper: 'anime_whisper',
  kotoba: 'kotoba',
  parakeet_es: 'parakeet',
  voxtral: 'voxtral',
};

export function getSttFamilyById(familyId: SttModelFamilyId): SttModelFamilyMeta {
  return STT_FAMILY_MAP.get(familyId) ?? STT_MODEL_FAMILIES[0];
}

export function getSttFamilyForQuality(quality: AiSttQuality): SttModelFamilyMeta {
  return getSttFamilyById(QUALITY_TO_FAMILY_ID[quality] ?? 'auto');
}

export function getActiveSttTier(quality: AiSttQuality): SttModelTier | null {
  const family = getSttFamilyForQuality(quality);
  if (family.tiers.length === 0) return null;
  const lookup = quality === 'deep' ? 'turbo' : quality;
  return family.tiers.find((t) => t.quality === lookup) ?? null;
}

export function resolveQualityForFamilyChange(
  familyId: SttModelFamilyId,
  currentQuality: AiSttQuality,
): AiSttQuality {
  if (QUALITY_TO_FAMILY_ID[currentQuality] === familyId) {
    return currentQuality;
  }
  return getSttFamilyById(familyId).defaultQuality;
}

export type CustomSttFamilyId =
  | 'qwen'
  | 'whisper'
  | 'cohere'
  | 'parakeet'
  | 'voxtral'
  | 'sensevoice'
  | 'moonshine'
  | 'wav2vec2'
  | 'kotoba'
  | 'anime_whisper'
  | 'http_asr'
  | 'generic_asr';

export type CustomSttEngineHint =
  | 'faster-whisper'
  | 'mlx-whisper'
  | 'mlx-audio'
  | 'onnx-asr'
  | 'transformers-asr'
  | 'http-asr'
  | 'auto';

export interface CustomSttInspectMeta {
  sizeBytes?: number;
  format?: string;
  architecture?: string;
}

export interface CustomSttModelAnalysis {
  label: string;
  family: CustomSttFamilyId;
  familyLabel: string;
  tier: SttTierId;
  tierLabel: 'Rápido' | 'Medio' | 'Alto';
  engineHint: CustomSttEngineHint;
  engineLabel: string;
  sizeMb?: number;
  sizeLabel?: string;
  reason: string;
}

const CUSTOM_STT_TIER_LABELS: Record<SttTierId, 'Rápido' | 'Medio' | 'Alto'> = {
  fast: 'Rápido',
  medium: 'Medio',
  high: 'Alto',
};

const CUSTOM_STT_FAMILY_LABELS: Record<CustomSttFamilyId, string> = {
  qwen: 'Qwen ASR',
  whisper: 'Whisper',
  cohere: 'Cohere Transcribe',
  parakeet: 'Parakeet / NeMo',
  voxtral: 'Voxtral',
  sensevoice: 'SenseVoice',
  moonshine: 'Moonshine',
  wav2vec2: 'Wav2Vec2',
  kotoba: 'Kotoba',
  anime_whisper: 'Anime-Whisper',
  http_asr: 'API HTTP de voz',
  generic_asr: 'Transcripción de voz',
};

const CUSTOM_STT_ENGINE_LABELS: Record<CustomSttEngineHint, string> = {
  'faster-whisper': 'CTranslate2',
  'mlx-whisper': 'MLX Whisper',
  'mlx-audio': 'MLX Audio',
  'onnx-asr': 'ONNX ASR',
  'transformers-asr': 'Transformers ASR',
  'http-asr': 'HTTP ASR',
  auto: 'Auto ASR',
};

function formatModelSizeMb(sizeMb: number): string {
  if (sizeMb >= 1024) {
    return `~${(sizeMb / 1024).toFixed(1)} GB`;
  }
  return `~${Math.max(1, Math.round(sizeMb))} MB`;
}

function detectCustomSttFamily(haystack: string, isHttp: boolean): CustomSttFamilyId {
  if (isHttp) return 'http_asr';
  if (/anime[-_ ]?whisper/.test(haystack)) return 'anime_whisper';
  if (/kotoba/.test(haystack)) return 'kotoba';
  if (/qwen/.test(haystack)) return 'qwen';
  if (/cohere/.test(haystack)) return 'cohere';
  if (/voxtral/.test(haystack)) return 'voxtral';
  if (/parakeet|canary|nemo|gigaam/.test(haystack)) return 'parakeet';
  if (/sense[-_ ]?voice|funasr/.test(haystack)) return 'sensevoice';
  if (/moonshine/.test(haystack)) return 'moonshine';
  if (/wav2vec|hubert|seamless|mms[-_ ]/.test(haystack)) return 'wav2vec2';
  if (/whisper/.test(haystack)) return 'whisper';
  return 'generic_asr';
}

function detectCustomSttEngine(
  family: CustomSttFamilyId,
  low: string,
  format?: string,
): CustomSttEngineHint {
  if (family === 'http_asr') return 'http-asr';
  if (format === 'onnx' || low.includes('onnx')) return 'onnx-asr';
  if (format === 'ct2') return 'faster-whisper';
  if (format === 'mlx' || low.includes('mlx')) {
    if (
      family === 'whisper' ||
      family === 'kotoba' ||
      family === 'anime_whisper'
    ) {
      return 'mlx-whisper';
    }
    return 'mlx-audio';
  }
  if (format === 'transformers') return 'transformers-asr';
  if (
    family === 'qwen' ||
    family === 'cohere' ||
    family === 'voxtral' ||
    family === 'sensevoice' ||
    family === 'moonshine' ||
    family === 'wav2vec2'
  ) {
    return 'transformers-asr';
  }
  if (family === 'parakeet') return 'onnx-asr';
  if (family === 'whisper' || family === 'kotoba' || family === 'anime_whisper') {
    return 'faster-whisper';
  }
  return 'auto';
}

export function classifyCustomSttModel(
  rawPathOrRepo: string,
  metaOrSizeBytes?: number | CustomSttInspectMeta,
): CustomSttModelAnalysis {
  const cleaned = (rawPathOrRepo || '').trim().replace(/[\\/]+$/, '');
  const isHttp = /^https?:\/\//i.test(cleaned);
  const parts = cleaned.split(/[\\/]+/).filter(Boolean);
  const rawBase = isHttp
    ? (() => {
        try {
          const u = new URL(cleaned);
          return u.host;
        } catch {
          return cleaned;
        }
      })()
    : parts[parts.length - 1] || cleaned || 'Modelo propio';
  const label = isHttp
    ? `Servidor ASR (${rawBase})`
    : rawBase.replace(/\.(bin|onnx|safetensors|npz|pt|gguf)$/i, '') || rawBase;

  const meta: CustomSttInspectMeta =
    typeof metaOrSizeBytes === 'number'
      ? { sizeBytes: metaOrSizeBytes }
      : metaOrSizeBytes ?? {};
  const low = cleaned.toLowerCase();
  const haystack = `${low} ${(meta.architecture || '').toLowerCase()}`;

  const family = detectCustomSttFamily(haystack, isHttp);
  const engineHint = detectCustomSttEngine(family, haystack, meta.format);

  let tier: SttTierId = 'medium';
  let sizeMb: number | undefined;
  let sizeLabel: string | undefined;
  let reason = 'Nivel equilibrado por defecto (si falla al cargar, se usa el predeterminado).';

  if (isHttp) {
    tier = 'medium';
    reason = 'Endpoint HTTP de transcripción de voz (fallback automático al modelo local).';
  } else if (
    typeof meta.sizeBytes === 'number' &&
    Number.isFinite(meta.sizeBytes) &&
    meta.sizeBytes > 0
  ) {
    sizeMb = Math.round((meta.sizeBytes / (1024 * 1024)) * 10) / 10;
    sizeLabel = formatModelSizeMb(sizeMb);
    if (sizeMb <= 300) {
      tier = 'fast';
      reason = `Detectado como Rápido por su tamaño en disco (${sizeLabel}).`;
    } else if (sizeMb <= 1150) {
      tier = 'medium';
      reason = `Detectado como Medio por su tamaño en disco (${sizeLabel}).`;
    } else {
      tier = 'high';
      reason = `Detectado como Alto por su tamaño en disco (${sizeLabel}).`;
    }
  } else if (
    /(?:^|[^a-z0-9])(?:tiny|base|nano|fast|lite|mini|250m|450m|0\.5b)(?:$|[^a-z0-9])/.test(haystack)
  ) {
    tier = 'fast';
    reason = 'Detectado como Rápido por el nombre del modelo.';
  } else if (/distil/.test(haystack)) {
    tier = 'medium';
    reason = 'Detectado como Medio (modelo destilado).';
  } else if (
    /(?:^|[^a-z0-9])(?:large|v3|kotoba|anime|1\.7b|2b|3b|4b|7b|voxtral|heavy|deep)(?:$|[^a-z0-9])/.test(
      haystack,
    )
  ) {
    tier = 'high';
    reason = 'Detectado como Alto por el nombre del modelo.';
  } else if (
    /(?:^|[^a-z0-9])(?:small|medium|turbo|0\.6b|0\.8b|1b|1\.5b|parakeet|sensevoice|wav2vec2|qwen|cohere|moonshine)(?:$|[^a-z0-9])/.test(
      haystack,
    )
  ) {
    tier = 'medium';
    reason = 'Detectado como Medio por el nombre o arquitectura del modelo.';
  }

  return {
    label,
    family,
    familyLabel: CUSTOM_STT_FAMILY_LABELS[family],
    tier,
    tierLabel: CUSTOM_STT_TIER_LABELS[tier],
    engineHint,
    engineLabel: CUSTOM_STT_ENGINE_LABELS[engineHint],
    ...(sizeMb !== undefined ? { sizeMb, sizeLabel } : {}),
    reason,
  };
}
