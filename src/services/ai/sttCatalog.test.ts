import { describe, expect, it } from 'vitest';
import {
  STT_MODEL_CATALOG,
  STT_MODEL_FAMILIES,
  STT_QUALITY_IDS,
  classifyCustomSttModel,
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

  it('classifies custom downloaded STT models by disk size and by model name', () => {
    const fastDisk = classifyCustomSttModel('C:/models/mi-whisper', 145 * 1024 * 1024);
    expect(fastDisk.tier).toBe('fast');
    expect(fastDisk.tierLabel).toBe('Rápido');
    expect(fastDisk.sizeLabel).toBe('~145 MB');

    const medDisk = classifyCustomSttModel('/models/custom-asr', 520 * 1024 * 1024);
    expect(medDisk.tier).toBe('medium');
    expect(medDisk.tierLabel).toBe('Medio');

    const highDisk = classifyCustomSttModel('/models/huge-asr', 1600 * 1024 * 1024);
    expect(highDisk.tier).toBe('high');
    expect(highDisk.tierLabel).toBe('Alto');
    expect(highDisk.sizeLabel).toBe('~1.6 GB');

    expect(classifyCustomSttModel('openai/whisper-tiny').tier).toBe('fast');
    expect(classifyCustomSttModel('Systran/faster-whisper-small').tier).toBe('medium');
    expect(classifyCustomSttModel('distil-whisper/distil-large-v3').tier).toBe('medium');
    const kotobaMlx = classifyCustomSttModel('kaiinui/kotoba-whisper-v2.0-mlx');
    expect(kotobaMlx.tier).toBe('high');
    expect(kotobaMlx.family).toBe('kotoba');
    expect(kotobaMlx.engineHint).toBe('mlx-whisper');

    const qwen06 = classifyCustomSttModel('Qwen/Qwen3-ASR-0.6B');
    expect(qwen06.family).toBe('qwen');
    expect(qwen06.familyLabel).toBe('Qwen ASR');
    expect(qwen06.tier).toBe('medium');

    const qwen17Mlx = classifyCustomSttModel('mlx-community/Qwen3-ASR-1.7B-4bit');
    expect(qwen17Mlx.family).toBe('qwen');
    expect(qwen17Mlx.tier).toBe('high');
    expect(qwen17Mlx.engineHint).toBe('mlx-audio');

    const senseVoice = classifyCustomSttModel('FunAudioLLM/SenseVoiceSmall');
    expect(senseVoice.family).toBe('sensevoice');
    expect(senseVoice.tier).toBe('medium');

    const moonshine = classifyCustomSttModel('UsefulSensors/moonshine-tiny');
    expect(moonshine.family).toBe('moonshine');
    expect(moonshine.tier).toBe('fast');

    const parakeet = classifyCustomSttModel('istupakov/parakeet-tdt-0.6b-v3-onnx');
    expect(parakeet.family).toBe('parakeet');
    expect(parakeet.engineHint).toBe('onnx-asr');

    const httpAsr = classifyCustomSttModel('http://127.0.0.1:8000/v1');
    expect(httpAsr.family).toBe('http_asr');
    expect(httpAsr.engineHint).toBe('http-asr');

    const byConfigJson = classifyCustomSttModel('C:/modelos/mi_modelo', {
      architecture: 'qwen3_asr',
      format: 'transformers',
      sizeBytes: 1500 * 1024 * 1024,
    });
    expect(byConfigJson.family).toBe('qwen');
    expect(byConfigJson.tier).toBe('high');
    expect(byConfigJson.engineHint).toBe('transformers-asr');
  });
});
