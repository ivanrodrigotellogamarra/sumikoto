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
