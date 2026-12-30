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
    sidebarLabel: 'Oído: Anime-Whisper (JP anime + ES)',
    setupLabel: 'Anime-Whisper (especialista JP anime/juegos + auxiliar ES)',
    scope: 'ja',
    sizeHint: '~1.4 GB / 736 MB CPU',
  },
  {
    id: 'kotoba',
    shortLabel: 'Kotoba v2.0',
    sidebarLabel: 'Oído: Kotoba v2.0 (JP + ES)',
    setupLabel: 'Kotoba-Whisper v2.0 (especialista JP real + auxiliar ES)',
    scope: 'ja',
    sizeHint: '~1.5 GB',
  },
  {
    id: 'parakeet_es',
    shortLabel: 'Parakeet TDT 0.6B',
    sidebarLabel: 'Oído: Parakeet TDT 0.6B (ES + aux JP)',
    setupLabel: 'Parakeet TDT 0.6B v3 (ES ultrarrápido CPU + auxiliar JP)',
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
