import { describe, expect, it } from 'vitest';
import {
  detectScript,
  getJaWordSegmenter,
  stripAnnotationToKana,
  stripAnnotationToKanji,
} from './japaneseText';

describe('japaneseText', () => {
  it('detects hiragana vs katakana script accurately', () => {
    expect(detectScript('みず')).toBe('hiragana');
    expect(detectScript('コーヒー')).toBe('katakana');
    expect(detectScript('たべるケーキ')).toBe('hiragana');
    expect(detectScript('')).toBe('hiragana');
    expect(detectScript('・・・')).toBe('hiragana');
  });

  it('strips furigana annotations to plain kanji or kana', () => {
    const sample = '{日本語|にほんご}を{勉強|べんきょう}する';
    expect(stripAnnotationToKanji(sample)).toBe('日本語を勉強する');
    expect(stripAnnotationToKana(sample)).toBe('にほんごをべんきょうする');
    expect(stripAnnotationToKanji('ひらがなだけ')).toBe('ひらがなだけ');
    expect(stripAnnotationToKana('ひらがなだけ')).toBe('ひらがなだけ');
  });

  it('returns a cached Japanese word segmenter when supported by runtime', () => {
    const first = getJaWordSegmenter();
    const second = getJaWordSegmenter();
    expect(first).toBe(second);

    if (first) {
      const segments = Array.from(first.segment('猫が水を飲む')).map((s) => s.segment);
      expect(segments.join('')).toBe('猫が水を飲む');
      expect(segments).toContain('猫');
      expect(segments).toContain('水');
    }
  });
});
