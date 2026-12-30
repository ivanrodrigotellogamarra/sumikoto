import { describe, expect, it } from 'vitest';
import {
  STT_MODEL_CATALOG,
  STT_MODEL_FAMILIES,
  STT_QUALITY_IDS,
  formatSttEngineBadge,
  getActiveSttTier,
  getSttFamilyForQuality,
  getSttModelMeta,
  isAiSttQuality,
  resolveQualityForFamilyChange,
} from './sttCatalog';

describe('sttCatalog', () => {
  it('contains all 13 ES/JP STT modes with auto first and unique IDs', () => {
    expect(STT_MODEL_CATALOG[0].id).toBe('auto');
    expect(STT_QUALITY_IDS).toHaveLength(13);
    expect(new Set(STT_QUALITY_IDS).size).toBe(13);

    for (const id of STT_QUALITY_IDS) {
      expect(isAiSttQuality(id)).toBe(true);
      const meta = getSttModelMeta(id);
      expect(meta.id).toBe(id);
      expect(meta.shortLabel.length).toBeGreaterThan(0);
      expect(meta.sidebarLabel.length).toBeGreaterThan(0);
      expect(meta.setupLabel.length).toBeGreaterThan(0);
    }
  });

  it('groups models into 8 families with expected tiers and preserves active tier on same family', () => {
    expect(STT_MODEL_FAMILIES).toHaveLength(8);
    expect(STT_MODEL_FAMILIES[0].id).toBe('auto');

    for (const id of STT_QUALITY_IDS) {
      const fam = getSttFamilyForQuality(id);
      expect(fam).toBeDefined();
    }

    const whisper = STT_MODEL_FAMILIES.find((f) => f.id === 'whisper')!;
    expect(whisper.tiers.map((t) => [t.label, t.quality])).toEqual([
      ['Rápido', 'fast'],
      ['Medio', 'medium'],
      ['Alto', 'turbo'],
    ]);
    expect(getActiveSttTier('deep')?.id).toBe('high');

    const cohere = STT_MODEL_FAMILIES.find((f) => f.id === 'cohere')!;
    expect(cohere.tiers.map((t) => t.quality)).toEqual(['cohere_nano', 'cohere']);

    const qwen3 = STT_MODEL_FAMILIES.find((f) => f.id === 'qwen3')!;
    expect(qwen3.tiers.map((t) => t.quality)).toEqual(['qwen3_asr', 'qwen3_asr_large']);

    for (const singleId of ['auto', 'anime_whisper', 'kotoba', 'parakeet', 'voxtral'] as const) {
      expect(STT_MODEL_FAMILIES.find((f) => f.id === singleId)!.tiers).toEqual([]);
      expect(getActiveSttTier(singleId === 'parakeet' ? 'parakeet_es' : singleId)).toBeNull();
    }

    expect(resolveQualityForFamilyChange('whisper', 'fast')).toBe('fast');
    expect(resolveQualityForFamilyChange('cohere', 'fast')).toBe('cohere_nano');
    expect(resolveQualityForFamilyChange('whisper', 'cohere')).toBe('turbo');
  });

  it('rejects invalid quality values and formats engine badges cleanly', () => {
    expect(isAiSttQuality('unknown')).toBe(false);
    expect(isAiSttQuality('')).toBe(false);
    expect(isAiSttQuality(null)).toBe(false);
    expect(formatSttEngineBadge('mlx-whisper')).toBe('MLX GPU');
    expect(formatSttEngineBadge('mlx-audio:cohere_asr_v2')).toBe('MLX Audio');
    expect(formatSttEngineBadge('onnx-asr')).toBe('ONNX CPU');
    expect(formatSttEngineBadge('faster-whisper')).toBe('CPU int8');
    expect(formatSttEngineBadge(undefined)).toBe('');
  });
});
