import { describe, expect, it } from 'vitest';
import type { PracticeCard } from '../types/app';
import {
  buildCombinedRollingSubtitleSegments,
  buildProgressiveSubtitleSegments,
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

describe('buildProgressiveSubtitleSegments', () => {
  it('builds kanjiByKana safely and nulls out ambiguous same-priority homophones', () => {
    const dict = buildWordGlossDictionary(
      [
        makeCard({ id: 'h1', kanji: '神', kana: 'かみ', meaningEs: 'dios' }),
        makeCard({ id: 'h2', kanji: '紙', kana: 'かみ', meaningEs: 'papel' }),
      ],
      [],
    );
    expect(dict.kanjiByKana?.get('こころ')?.surface).toBe('心');
    expect(dict.kanjiByKana?.get('すこし')?.surface).toBe('少し');
    expect(dict.kanjiByKana?.get('かみ')).toBeNull();
  });

  it('keeps active trailing syllables in kana and upgrades completed known words to kanji while live', () => {
    const dict = buildWordGlossDictionary([], []);

    const s1 = buildProgressiveSubtitleSegments('こ', dict, { isLive: true });
    expect(s1).toHaveLength(1);
    expect(s1[0].text).toBe('こ');
    expect(s1[0].isLiveKana).toBe(true);

    const s2 = buildProgressiveSubtitleSegments('こころ', dict, { isLive: true });
    expect(s2).toHaveLength(1);
    expect(s2[0].text).toBe('こころ');
    expect(s2[0].isLiveKana).toBe(true);

    const s3 = buildProgressiveSubtitleSegments('こころがすこ', dict, { isLive: true });
    expect(s3[0].text).toBe('心');
    expect(s3[0].reading).toBe('こころ');
    expect(s3[0].hasKanji).toBe(true);
    expect(s3[0].isLiveDraft).toBe(true);
    expect(s3[1].text).toBe('が');
    expect(s3[1].isLiveDraft).toBe(true);
    expect(s3[2].text).toBe('すこ');
    expect(s3[2].isLiveKana).toBe(true);
    expect(s3[2].isLiveDraft).toBe(true);
    expect(s3[2].needsLookup).toBe(false);
  });

  it('combines frozen white lockedPrefix segments with warm cream-yellow liveTail segments', () => {
    const dict = buildWordGlossDictionary([], []);
    const combined = buildCombinedRollingSubtitleSegments({
      lockedPrefix: '心は少し',
      liveTail: 'つら',
      dict,
    });
    const frozenFirst = combined.find((s) => s.text === '心');
    const liveLast = combined[combined.length - 1];
    expect(frozenFirst?.isLiveDraft).toBeFalsy();
    expect(combined.some((s) => s.text === ' ')).toBe(true);
    expect(liveLast.text).toBe('つら');
    expect(liveLast.isLiveDraft).toBe(true);
    expect(liveLast.isLiveKana).toBe(true);

    // Intra-utterance liveStablePrefix renders white frozen seamlessly before liveTail with NO extra space
    const intra = buildCombinedRollingSubtitleSegments({
      lockedPrefix: '',
      liveStablePrefix: '何もかも',
      liveTail: '書いてあ',
      dict,
      allowOnlineLookup: true,
    });
    expect(intra.some((s) => s.text === ' ')).toBe(false);
    const stableSeg = intra.find((s) => !s.isLiveDraft);
    const tailSeg = intra[intra.length - 1];
    expect(stableSeg).toBeDefined();
    expect(stableSeg?.needsLookup).toBeFalsy();
    expect(tailSeg.isLiveDraft).toBe(true);
  });

  it('replaces unknown kanji with aligned kana from kanaHint and clears stuck lookup flags offline', () => {
    const dict = buildWordGlossDictionary(
      [makeCard({ kanji: '来た', kana: 'きた', meaningEs: 'vino' })],
      [],
    );

    const replaced = buildProgressiveSubtitleSegments('鬼殺隊が来た', dict, {
      isLive: false,
      kanaHint: 'きさつたいがきた',
      allowOnlineLookup: true,
    });
    expect(replaced[0].text).toBe('きさつたい');
    expect(replaced[0].hasKanji).toBe(false);
    expect(replaced[0].needsLookup).toBe(false);

    const offlineNoHint = buildProgressiveSubtitleSegments('鬼殺隊！', dict, {
      isLive: false,
      allowOnlineLookup: false,
    });
    const unk = offlineNoHint.find((s) => s.text.includes('鬼'));
    expect(unk?.needsLookup).toBeFalsy();

    // Reading-only dynamic entry (e.g. anime proper noun where only reading is known) renders in kana
    const dictWithReadingOnly = buildWordGlossDictionary(
      [makeCard({ kanji: '来た', kana: 'きた', meaningEs: 'vino' })],
      [],
      { 呉: { reading: 'くれ', meaningEs: '' } },
    );
    const readingOnlyRendered = buildProgressiveSubtitleSegments('呉に来た', dictWithReadingOnly, {
      isLive: false,
      allowOnlineLookup: true,
    });
    expect(readingOnlyRendered[0].text).toBe('くれ');
    expect(readingOnlyRendered[0].hasKanji).toBe(false);
    expect(readingOnlyRendered[0].needsLookup).toBe(false);

    // Mixed kanji/kana kanaHint expands known kanji words before aligning unknown kanji
    const mixedHint = buildProgressiveSubtitleSegments('鬼殺隊が来た', dict, {
      isLive: false,
      kanaHint: 'きさつたいが来た',
      allowOnlineLookup: true,
    });
    expect(mixedHint[0].text).toBe('きさつたい');
    expect(mixedHint[0].hasKanji).toBe(false);
  });
});
