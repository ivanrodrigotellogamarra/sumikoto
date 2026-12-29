import { describe, expect, it } from 'vitest';
import type { PracticeCard } from '../types/app';
import {
  buildWordGlossDictionary,
  collectUnresolvedJapaneseWords,
  segmentAnnotatedJapanese,
  type GlossedTextSegment,
} from './japaneseWordGloss';

function makeCard(overrides: Partial<PracticeCard>): PracticeCard {
  return {
    id: 'custom-1',
    rank: 1,
    sourceGroup: 'custom',
    kana: 'さくらもち',
    kanji: '桜餅',
    commonKanji: true,
    romajiHints: ['sakuramochi'],
    meaningEs: 'pastel de cerezo',
    category: 'comida',
    script: 'hiragana',
    wordKind: 'concrete',
    usualKana: false,
    contextBeforeJa: '',
    contextAfterJa: '',
    contextEs: '',
    ...overrides,
  };
}

describe('buildWordGlossDictionary', () => {
  it('registers built-in words, custom PracticeCards, and dynamic glosses', () => {
    const customCard = makeCard({
      kanji: '桜餅',
      kana: 'さくらもち',
      meaningEs: 'pastel de cerezo',
    });
    const dict = buildWordGlossDictionary([customCard], [], {
      超伝導: { reading: 'ちょうでんどう', meaningEs: 'superconducción' },
    });

    expect(dict.bySurface.get('桜餅')?.meaningEs).toBe('pastel de cerezo');
    expect(dict.bySurface.get('さくらもち')?.meaningEs).toBe('pastel de cerezo');
    expect(dict.bySurface.get('超伝導')?.reading).toBe('ちょうでんどう');
    expect(dict.bySurface.get('超伝導')?.meaningEs).toBe('superconducción');
    expect(dict.maxKeyLen).toBeGreaterThanOrEqual(4);
  });
});

describe('segmentAnnotatedJapanese', () => {
  it('handles furigana, kanji, and kana script modes', () => {
    const dict = buildWordGlossDictionary([makeCard({ kanji: '桜餅', kana: 'さくらもち' })], []);

    const furi = segmentAnnotatedJapanese('{桜餅|さくらもち}', dict, 'furigana');
    expect(furi[0].text).toBe('桜餅');
    expect(furi[0].reading).toBe('さくらもち');
    expect(furi[0].hasKanji).toBe(true);
    expect(furi[0].meaningEs).toBe('pastel de cerezo');

    const kana = segmentAnnotatedJapanese('{桜餅|さくらもち}', dict, 'kana');
    expect(kana[0].text).toBe('さくらもち');
    expect(kana[0].hasKanji).toBe(false);
    expect(kana[0].reading).toBeUndefined();
    expect(kana[0].meaningEs).toBe('pastel de cerezo');
  });

  it('merges okurigana following an annotated kanji stem', () => {
    const dict = buildWordGlossDictionary(
      [makeCard({ kanji: '言う', kana: 'いう', meaningEs: 'decir' })],
      [],
    );

    const segs = segmentAnnotatedJapanese('{言|い}う', dict, 'furigana');
    expect(segs).toHaveLength(1);
    expect(segs[0].text).toBe('言う');
    expect(segs[0].reading).toBe('いう');
    expect(segs[0].meaningEs).toBe('decir');
    expect(segs[0].isWord).toBe(true);
  });

  it('segments plain text into dictionary words, grammar endings, particles, and plain punctuation', () => {
    const dict = buildWordGlossDictionary([], []);
    const segs = segmentAnnotatedJapanese('水は大切です。', dict, 'furigana');

    expect(segs.some((s) => s.isParticle && s.text === 'は')).toBe(true);
    expect(segs.some((s) => s.isGrammar && s.text === 'です')).toBe(true);
    expect(segs.some((s) => !s.isWord && s.text.includes('。'))).toBe(true);
  });

  it('marks unknown kanji compounds for lookup and resolves them once added to dynamicGlosses', () => {
    const baseDict = buildWordGlossDictionary([], []);
    const unknownSegs = segmentAnnotatedJapanese('鬼殺隊！', baseDict, 'furigana');
    const unresolved = collectUnresolvedJapaneseWords(unknownSegs);
    expect(unresolved.some((w) => w.includes('鬼'))).toBe(true);

    const resolvedDict = buildWordGlossDictionary([], [], {
      鬼殺隊: { reading: 'きさつたい', meaningEs: 'cuerpo de cazademonios' },
    });
    const resolvedSegs = segmentAnnotatedJapanese('鬼殺隊！', resolvedDict, 'furigana');
    const target = resolvedSegs.find((s) => s.text === '鬼殺隊');
    expect(target).toBeDefined();
    expect(target?.reading).toBe('きさつたい');
    expect(target?.meaningEs).toBe('cuerpo de cazademonios');
    expect(target?.needsLookup).toBeFalsy();
  });
});

describe('collectUnresolvedJapaneseWords', () => {
  it('deduplicates, trims, skips single-char non-kanji, and enforces the 16-item cap', () => {
    const segments: GlossedTextSegment[] = [
      { text: ' あ ', hasKanji: false, isWord: true, needsLookup: true },
      { text: '鬼', hasKanji: true, isWord: true, needsLookup: true },
      { text: ' 鬼 ', hasKanji: true, isWord: true, needsLookup: true },
      { text: 'かな', hasKanji: false, isWord: true, needsLookup: true },
      { text: '既知', hasKanji: true, isWord: true, needsLookup: false },
      ...Array.from({ length: 20 }, (_, i) => ({
        text: `語${i}`,
        hasKanji: true,
        isWord: true,
        needsLookup: true,
      })),
    ];

    const out = collectUnresolvedJapaneseWords(segments);
    expect(out).toHaveLength(16);
    expect(out[0]).toBe('鬼');
    expect(out[1]).toBe('かな');
    expect(out).not.toContain('あ');
    expect(out).not.toContain('既知');
  });
});
