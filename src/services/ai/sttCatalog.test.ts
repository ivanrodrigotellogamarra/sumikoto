import { describe, expect, it } from 'vitest';
import {
  STT_MODEL_CATALOG,
  STT_QUALITY_IDS,
  formatSttEngineBadge,
  getSttModelMeta,
  isAiSttQuality,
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
